//! Lets the app ask for notifications about a bus.

use axum::{
    Json,
    extract::{Path, State, rejection::JsonRejection},
    http::StatusCode,
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

use super::{AppState, Cached, cached};
use crate::{
    domain::{
        alerts::{Leg, Plan, Purpose},
        ids::{StopId, TripId},
        service_time::toronto_date,
    },
    error::ApiError,
    services::push::RawSubscription,
};

const LONGEST_WALK_MINUTES: u8 = 60;

#[derive(Serialize)]
pub struct KeyResponse {
    key: String,
}

pub async fn key(State(state): State<AppState>) -> Cached<KeyResponse> {
    let key = state.alerts.push.public_key();
    cached("no-store", KeyResponse { key })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertsRequest {
    subscription: RawSubscription,
    purpose: PurposeRequest,
    rides: Vec<RideRequest>,
    /// When the first bus is scheduled to leave its first stop. It tells which
    /// day's trip this is.
    departure: DateTime<Utc>,
    /// Worked out on the phone, so that its location need not be sent.
    walk_minutes: Option<u8>,
    on_board: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum PurposeRequest {
    Reminder,
    Ride,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RideRequest {
    trip_id: TripId,
    board: StopId,
    alight: StopId,
}

/// The app makes up a random ID, so asking twice changes nothing, and only the
/// phone that knows the ID can change or remove the alerts.
pub async fn set(
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Result<Json<AlertsRequest>, JsonRejection>,
) -> Result<StatusCode, ApiError> {
    let Json(body) = body.map_err(|_| ApiError::InvalidAlerts)?;
    let is_id = (16..=64).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_hexdigit());
    if !is_id
        || body
            .walk_minutes
            .is_some_and(|minutes| minutes > LONGEST_WALK_MINUTES)
    {
        return Err(ApiError::InvalidAlerts);
    }
    let subscription = state
        .alerts
        .push
        .accept(&body.subscription)
        .ok_or(ApiError::InvalidAlerts)?;

    let legs: Vec<Leg> = body
        .rides
        .into_iter()
        .map(|ride| Leg {
            trip_id: ride.trip_id,
            board: ride.board,
            alight: ride.alight,
        })
        .collect();
    let schedule = state.schedules.current();
    // A bus after midnight belongs to the day before.
    let date = toronto_date(body.departure);
    let plan = [Some(date), date.pred_opt()]
        .into_iter()
        .flatten()
        .map(|service_date| Plan {
            purpose: match body.purpose {
                PurposeRequest::Reminder => Purpose::Reminder,
                PurposeRequest::Ride => Purpose::Ride,
            },
            legs: legs.clone(),
            service_date,
            walk: body
                .walk_minutes
                .map(|minutes| Duration::minutes(minutes.into())),
            on_board: body.on_board,
        })
        .find(|plan| plan.is_valid(&schedule) && plan.departure(&schedule) == Some(body.departure))
        .ok_or(ApiError::TripNotFound)?;

    state
        .alerts
        .set(id, subscription, plan)
        .map_err(|_| ApiError::TooManyAlerts)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove(State(state): State<AppState>, Path(id): Path<String>) -> StatusCode {
    state.alerts.remove(&id);
    StatusCode::NO_CONTENT
}
