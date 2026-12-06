use std::{error::Error, fmt};

use relay360_core::{message::ValidationError, ports::StorageError};

#[derive(Debug)]
pub enum ApplicationError {
    InvalidRequest(ValidationError),
    SenderUnavailable,
    PromotionalConsentRequired,
    RecipientSuppressed,
    IdempotencyConflict,
    MessageNotFound,
    TemplateNotFound,
    Unavailable(StorageError),
}

impl fmt::Display for ApplicationError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let message = match self {
            Self::InvalidRequest(error) => return error.fmt(formatter),
            Self::SenderUnavailable => "sender is unavailable for this channel",
            Self::PromotionalConsentRequired => {
                "recipient consent is required for promotional email"
            }
            Self::RecipientSuppressed => "recipient is suppressed for promotional email",
            Self::IdempotencyConflict => "idempotency key was used for a different request",
            Self::MessageNotFound => "message not found",
            Self::TemplateNotFound => "email template not found",
            Self::Unavailable(_) => "the messaging service is temporarily unavailable",
        };
        formatter.write_str(message)
    }
}

impl Error for ApplicationError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::InvalidRequest(error) => Some(error),
            Self::Unavailable(error) => Some(error.as_ref()),
            _ => None,
        }
    }
}

impl From<ValidationError> for ApplicationError {
    fn from(error: ValidationError) -> Self {
        Self::InvalidRequest(error)
    }
}

impl From<StorageError> for ApplicationError {
    fn from(error: StorageError) -> Self {
        Self::Unavailable(error)
    }
}
