//! Journeys between two places, each given as a set of stops.

use axum::extract::{Query, State, rejection::QueryRejection};
use chrono::{DateTime, NaiveDate, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

use super::{
    AppState, Cached, cached,
    parts::{BusSummary, CallStatus, ServiceStatus, StopSummary, estimator, local},
};
use crate::{
    domain::{
        eta::{Estimator, Outlook, Source},
        ids::{StopId, TripId},
        journeys::{Call, Journey, Onward, Planner, Ride},
        schedule::{Branch, Schedule},
        service_time::toronto_date,
    },
    error::ApiError,
    services::live_feed::FeedStatus,
};

const DEFAULT_LIMIT: usize = 3;
const MAX_LIMIT: usize = 20;
/// Up to 45 stops of Route 90 are within a walk of one place.
const MAX_STOPS: usize = 60;

#[derive(Deserialize)]
pub struct JourneysQuery {
    /// Stop IDs separated by commas.
    from: String,
    to: String,
    limit: Option<usize>,
    /// Asks for every stop that would do, and for journeys that are worth it
    /// only to someone who lives nearer to their stops.
    #[serde(default)]
    choices: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JourneysResponse {
    date: NaiveDate,
    service_status: ServiceStatus,
    /// The first later date with a bus from any of the `from` stops.
    next_service_date: Option<NaiveDate>,
    predictions_status: FeedStatus,
    journeys: Vec<JourneyResponse>,
    /// Scheduled boarding times of cancelled buses, up to the last journey
    /// listed.
    canceled_departures: Vec<DateTime<Tz>>,
}

#[derive(Serialize)]
struct JourneyResponse {
    transfer: Transfer,
    /// One ride, or two that meet at Meadowvale.
    rides: Vec<RideResponse>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
enum Transfer {
    None,
    StayOnboard,
    ChangeBuses,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RideResponse {
    trip_id: TripId,
    headsign: String,
    branch: Branch,
    vehicle: Option<BusSummary>,
    board: CallResponse,
    alight: CallResponse,
    /// Every stop of the starting place where this bus can be caught, on the
    /// first ride. Empty unless asked for.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    board_choices: Vec<CallResponse>,
    /// The same for getting off, on the last ride.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alight_choices: Vec<CallResponse>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CallResponse {
    stop: StopSummary,
    scheduled_time: DateTime<Tz>,
    estimated_time: Option<DateTime<Tz>>,
    estimate_source: Option<Source>,
    status: CallStatus,
}

pub async fn journeys(
    State(state): State<AppState>,
    query: Result<Query<JourneysQuery>, QueryRejection>,
) -> Result<Cached<JourneysResponse>, ApiError> {
    let Query(query) = query.map_err(|_| ApiError::InvalidJourneysQuery)?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT);
    if !(1..=MAX_LIMIT).contains(&limit) {
        return Err(ApiError::InvalidJourneysQuery);
    }
    let schedule = state.schedules.current();
    let mut from = stop_ids(&schedule, &query.from)?;
    let mut to = stop_ids(&schedule, &query.to)?;
    // Buses leave Meadowvale from one stop and arrive at another. To a
    // traveller they are one place.
    if let (Some(start), Some(end)) = (schedule.terminal(), schedule.drop_off()) {
        for stops in [&mut from, &mut to] {
            for (one, other) in [(start, end), (end, start)] {
                if stops.contains(&one.id) && !stops.contains(&other.id) {
                    stops.push(other.id.clone());
                }
            }
        }
    }
    if from.iter().any(|stop| to.contains(stop)) {
        return Err(ApiError::InvalidJourneysQuery);
    }

    let live = state.live.snapshot(&schedule).await;
    let now = (state.now)();
    let today = toronto_date(now);
    let estimator = estimator(&state, &schedule, Some(&live), now);
    let planner = Planner {
        estimator: &estimator,
        from: &from,
        to: &to,
    };
    // Yesterday's last buses can run past midnight.
    let mut plan = planner.plan(today.pred_opt().into_iter().chain([today]));
    if !query.choices {
        plan.drop_pointless();
    }
    // Near the end of the day only cancelled buses may be left, so show them.
    let listed_until = plan
        .journeys
        .get(limit - 1)
        .map(|journey| journey.first.board.scheduled);
    plan.journeys.truncate(limit);

    let body = JourneysResponse {
        date: today,
        service_status: ServiceStatus::new(&schedule, &from, today, plan.journeys.is_empty()),
        next_service_date: today.succ_opt().and_then(|tomorrow| {
            from.iter()
                .filter_map(|stop| schedule.next_departure_date(stop, tomorrow))
                .min()
        }),
        predictions_status: live.predictions_status(state.freshness, now),
        canceled_departures: plan
            .canceled
            .iter()
            .map(|call| call.scheduled)
            .filter(|time| listed_until.is_none_or(|until| *time <= until))
            .map(local)
            .collect(),
        journeys: plan
            .journeys
            .iter()
            .map(|journey| describe(&planner, journey, query.choices))
            .collect::<Option<_>>()
            .unwrap_or_default(),
    };
    Ok(cached("no-store", body))
}

fn stop_ids(schedule: &Schedule, text: &str) -> Result<Vec<StopId>, ApiError> {
    let ids: Vec<StopId> = text.split(',').map(StopId::from).collect();
    if ids.len() > MAX_STOPS || text.is_empty() {
        return Err(ApiError::InvalidJourneysQuery);
    }
    if ids.iter().any(|id| schedule.stop(id).is_none()) {
        return Err(ApiError::StopNotFound);
    }
    Ok(ids)
}

fn describe<'a>(
    planner: &Planner<'a>,
    journey: &Journey<'a>,
    with_choices: bool,
) -> Option<JourneyResponse> {
    let estimator = planner.estimator;
    let choices = |calls: Vec<Call<'_>>| -> Option<Vec<CallResponse>> {
        calls
            .iter()
            .map(|call| describe_call(estimator.schedule, call, estimator.now))
            .collect()
    };
    let first = describe_ride(estimator, &journey.first)?;
    let (transfer, second) = match &journey.onward {
        Onward::None => (Transfer::None, None),
        Onward::StayOnboard(ride) => (Transfer::StayOnboard, Some(ride)),
        Onward::ChangeBuses(ride) => (Transfer::ChangeBuses, Some(ride)),
    };
    let mut rides = vec![first];
    if let Some(ride) = second {
        rides.push(describe_ride(estimator, ride)?);
    }
    if with_choices {
        rides.first_mut()?.board_choices = choices(planner.boarding_choices(journey))?;
        rides.last_mut()?.alight_choices = choices(planner.alighting_choices(journey))?;
    }
    Some(JourneyResponse { transfer, rides })
}

fn describe_ride(estimator: &Estimator<'_>, ride: &Ride<'_>) -> Option<RideResponse> {
    let visit = &ride.board.visit;
    Some(RideResponse {
        trip_id: visit.trip.id.clone(),
        headsign: visit.trip.headsign.clone(),
        branch: visit.trip.branch,
        vehicle: BusSummary::on(estimator, visit.trip, visit.service_date),
        board: describe_call(estimator.schedule, &ride.board, estimator.now)?,
        alight: describe_call(estimator.schedule, &ride.alight, estimator.now)?,
        board_choices: Vec::new(),
        alight_choices: Vec::new(),
    })
}

fn describe_call(schedule: &Schedule, call: &Call<'_>, now: DateTime<Utc>) -> Option<CallResponse> {
    let estimate = match call.outlook {
        Outlook::Estimated(estimate) => Some(estimate),
        Outlook::ScheduleOnly | Outlook::Passed | Outlook::Canceled => None,
    };
    Some(CallResponse {
        stop: schedule.stop(&call.visit.stop_time.stop_id)?.into(),
        scheduled_time: local(call.scheduled),
        estimated_time: estimate.map(|estimate| local(estimate.time)),
        estimate_source: estimate.map(|estimate| estimate.source),
        status: CallStatus::new(call.outlook, now),
    })
}
