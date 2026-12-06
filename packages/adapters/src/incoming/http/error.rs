use axum::{
    Json,
    extract::rejection::JsonRejection,
    http::{HeaderValue, StatusCode, header::WWW_AUTHENTICATE},
    response::{IntoResponse, Response},
};
use relay360_application::ApplicationError;
use relay360_core::message::{ApiError, ApiErrorCode};

pub(crate) struct HttpError(StatusCode, ApiError);

impl HttpError {
    fn new(status: StatusCode, code: ApiErrorCode, message: impl Into<String>) -> Self {
        Self(
            status,
            ApiError {
                code,
                message: message.into(),
            },
        )
    }

    pub(crate) fn unauthenticated() -> Self {
        Self::new(
            StatusCode::UNAUTHORIZED,
            ApiErrorCode::Unauthenticated,
            "missing or invalid API key",
        )
    }

    pub(crate) fn invalid_request(message: &'static str) -> Self {
        Self::new(
            StatusCode::BAD_REQUEST,
            ApiErrorCode::InvalidRequest,
            message,
        )
    }

    pub(crate) fn from_json_rejection(rejection: JsonRejection) -> Self {
        match rejection.status() {
            StatusCode::PAYLOAD_TOO_LARGE => Self::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                ApiErrorCode::InvalidRequest,
                "request body is too large",
            ),
            StatusCode::UNSUPPORTED_MEDIA_TYPE => Self::new(
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                ApiErrorCode::InvalidRequest,
                "Content-Type must identify a JSON body",
            ),
            _ => Self::invalid_request(
                "request body must be valid JSON matching the selected channel",
            ),
        }
    }
}

impl From<ApplicationError> for HttpError {
    fn from(error: ApplicationError) -> Self {
        let (status, code) = match &error {
            ApplicationError::InvalidRequest(_) => {
                (StatusCode::BAD_REQUEST, ApiErrorCode::InvalidRequest)
            }
            ApplicationError::SenderUnavailable
            | ApplicationError::PromotionalConsentRequired
            | ApplicationError::RecipientSuppressed => {
                (StatusCode::FORBIDDEN, ApiErrorCode::Forbidden)
            }
            ApplicationError::IdempotencyConflict => {
                (StatusCode::CONFLICT, ApiErrorCode::IdempotencyConflict)
            }
            ApplicationError::MessageNotFound | ApplicationError::TemplateNotFound => {
                (StatusCode::NOT_FOUND, ApiErrorCode::NotFound)
            }
            ApplicationError::Unavailable(_) => {
                (StatusCode::SERVICE_UNAVAILABLE, ApiErrorCode::Unavailable)
            }
        };
        Self::new(status, code, error.to_string())
    }
}

impl IntoResponse for HttpError {
    fn into_response(self) -> Response {
        let mut response = (self.0, Json(self.1)).into_response();
        if self.0 == StatusCode::UNAUTHORIZED {
            response
                .headers_mut()
                .insert(WWW_AUTHENTICATE, HeaderValue::from_static("Bearer"));
        }
        response
    }
}
