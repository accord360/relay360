use serde::{Deserialize, Serialize};

use crate::message::MessageKey;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryStatus {
    Queued,
    Submitted,
    Delivered,
    Failed,
    Suppressed,
    DeliveryUnknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StatusUpdate {
    Submitted,
    Delivered,
    Failed,
    SuppressedBeforeDispatch,
    AcceptanceUnknown,
    RetryAfterConfirmedRejection,
}

impl DeliveryStatus {
    pub fn apply(self, update: StatusUpdate) -> Self {
        use DeliveryStatus::{Delivered, DeliveryUnknown, Failed, Queued, Submitted, Suppressed};

        match (self, update) {
            (Queued | DeliveryUnknown, StatusUpdate::Submitted) => Submitted,
            (Queued | Submitted | DeliveryUnknown, StatusUpdate::Delivered) => Delivered,
            (Queued | Submitted | DeliveryUnknown, StatusUpdate::Failed) => Failed,
            (Queued, StatusUpdate::SuppressedBeforeDispatch) => Suppressed,
            (Queued, StatusUpdate::AcceptanceUnknown) => DeliveryUnknown,
            (DeliveryUnknown, StatusUpdate::RetryAfterConfirmedRejection) => Queued,
            _ => self,
        }
    }
}

/// A provider submission attempt. The runtime persists it before calling the gateway.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeliveryAttempt {
    pub attempt_id: String,
    pub message_key: MessageKey,
    pub integration_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SubmissionOutcome {
    Suppressed,
    Accepted { provider_message_id: String },
    RejectedRetryable,
    RejectedPermanent,
    AcceptanceUnknown,
}

/// A normalized callback after an adapter verifies its source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeliveryEvent {
    pub tenant_id: String,
    pub integration_id: String,
    pub provider_event_id: String,
    pub provider_message_id: String,
    pub outcome: ProviderEventOutcome,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderEventOutcome {
    Submitted,
    Delivered,
    Failed,
}

impl From<ProviderEventOutcome> for StatusUpdate {
    fn from(outcome: ProviderEventOutcome) -> Self {
        match outcome {
            ProviderEventOutcome::Submitted => Self::Submitted,
            ProviderEventOutcome::Delivered => Self::Delivered,
            ProviderEventOutcome::Failed => Self::Failed,
        }
    }
}
