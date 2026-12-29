//! Errors that can be returned to API clients.

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use thiserror::Error;

/// The messages are public, so they must not contain internal details.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum ApiError {
    #[error("This address does not exist.")]
    NotFound,
    #[error("This address does not support that method.")]
    MethodNotAllowed,
    #[error("Route 90 has no stop with this ID.")]
    StopNotFound,
    #[error("The current schedule has no upcoming trip with this ID.")]
    TripNotFound,
    #[error("Use a date such as 2026-12-24 and a limit from 1 to 200.")]
    InvalidDeparturesQuery,
    #[error("Give `from` and `to` as up to 6 different stop IDs each, and a limit from 1 to 20.")]
    InvalidJourneysQuery,
    #[error("These alerts can't be set. Update the app and try again.")]
    InvalidAlerts,
    #[error("Too many alerts are set. Cancel one, or try again later.")]
    TooManyAlerts,
    #[error("Live bus data is not available right now.")]
    LiveUnavailable,
}

impl ApiError {
    // Each `match` must cover every variant. Adding an error without choosing
    // its status and code is therefore a compile error.
    fn status(self) -> StatusCode {
        match self {
            Self::NotFound | Self::StopNotFound | Self::TripNotFound => StatusCode::NOT_FOUND,
            Self::MethodNotAllowed => StatusCode::METHOD_NOT_ALLOWED,
            Self::InvalidDeparturesQuery | Self::InvalidJourneysQuery | Self::InvalidAlerts => {
                StatusCode::BAD_REQUEST
            }
            Self::TooManyAlerts => StatusCode::TOO_MANY_REQUESTS,
            Self::LiveUnavailable => StatusCode::SERVICE_UNAVAILABLE,
        }
    }

    fn code(self) -> &'static str {
        match self {
            Self::NotFound => "NOT_FOUND",
            Self::MethodNotAllowed => "METHOD_NOT_ALLOWED",
            Self::StopNotFound => "STOP_NOT_FOUND",
            Self::TripNotFound => "TRIP_NOT_FOUND",
            Self::InvalidDeparturesQuery | Self::InvalidJourneysQuery => "INVALID_QUERY",
            Self::InvalidAlerts => "INVALID_ALERTS",
            Self::TooManyAlerts => "TOO_MANY_ALERTS",
            Self::LiveUnavailable => "LIVE_UNAVAILABLE",
        }
    }

    fn retryable(self) -> bool {
        match self {
            Self::NotFound
            | Self::MethodNotAllowed
            | Self::StopNotFound
            | Self::TripNotFound
            | Self::InvalidDeparturesQuery
            | Self::InvalidJourneysQuery
            | Self::InvalidAlerts
            | Self::TooManyAlerts => false,
            Self::LiveUnavailable => true,
        }
    }
}

#[derive(Serialize)]
struct ErrorBody {
    error: ErrorDetail,
}

#[derive(Serialize)]
struct ErrorDetail {
    code: &'static str,
    message: String,
    retryable: bool,
}

/// Lets handlers return `Result<T, ApiError>`: Axum calls this to turn the
/// error into a response.
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = ErrorBody {
            error: ErrorDetail {
                code: self.code(),
                message: self.to_string(),
                retryable: self.retryable(),
            },
        };
        (self.status(), Json(body)).into_response()
    }
}
