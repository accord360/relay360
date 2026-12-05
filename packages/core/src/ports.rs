//! Interfaces implemented by storage and provider packages.

use std::{error::Error, future::Future, pin::Pin};

use crate::{
    delivery::{DeliveryAttempt, SubmissionOutcome},
    message::{
        Channel, IdempotencyKey, Message, MessageKey, SendAccepted, TenantId, ValidatedSubmission,
    },
};

pub type PortFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;
pub type StorageError = Box<dyn Error + Send + Sync>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Acceptance {
    Created(SendAccepted),
    Replayed(SendAccepted),
    IdempotencyConflict,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum IdempotencyCheck {
    Unused,
    Replayed(SendAccepted),
    Conflict,
}

pub trait MessageStore: Send + Sync {
    /// Checks a tenant's send key against the normalized request without reserving it.
    fn check_idempotency<'a>(
        &'a self,
        tenant: &'a TenantId,
        idempotency_key: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<IdempotencyCheck, StorageError>>;

    /// Stores a new queued message, the original acceptance response, and a dispatch job atomically.
    /// Implementations must scope the key to the message's tenant and the send operation.
    /// A replay compares validated payloads and returns the original acceptance response.
    /// Repeat the idempotency check inside this atomic operation even after a prior check.
    fn accept<'a>(
        &'a self,
        key: &'a MessageKey,
        idempotency_key: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<Acceptance, StorageError>>;

    fn get<'a>(
        &'a self,
        key: &'a MessageKey,
    ) -> PortFuture<'a, Result<Option<Message>, StorageError>>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PromotionalPermission {
    Consented,
    NoConsent,
    Suppressed,
}

pub trait SendPolicyStore: Send + Sync {
    /// Returns true when this tenant has an enabled, verified sender for the requested channel.
    fn sender_is_enabled<'a>(
        &'a self,
        tenant: &'a TenantId,
        sender_id: &'a str,
        channel: Channel,
    ) -> PortFuture<'a, Result<bool, StorageError>>;

    /// Resolve the recipient within this tenant. An active suppression takes precedence over consent.
    fn promotional_permission<'a>(
        &'a self,
        tenant: &'a TenantId,
        recipient: &'a str,
    ) -> PortFuture<'a, Result<PromotionalPermission, StorageError>>;
}

pub trait ChannelGateway: Send + Sync {
    /// Submits an attempt using the configured integration. The supplied attempt ID can be
    /// used as the provider idempotency key when the integration supports safe replay.
    /// Outcomes with ambiguous acceptance must be reported as `AcceptanceUnknown`.
    fn submit<'a>(
        &'a self,
        attempt: &'a DeliveryAttempt,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, SubmissionOutcome>;
}
