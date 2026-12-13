//! Interfaces implemented by storage and provider packages.

use std::{error::Error, future::Future, pin::Pin};

use crate::{
    delivery::{DeliveryAttempt, SubmissionOutcome},
    message::{
        Channel, IdempotencyKey, Message, MessageKey, SendAccepted, SendRequest, TenantId,
        ValidatedSubmission,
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
    /// A replay compares original_request() payloads and returns the original acceptance response.
    /// Store request() as the immutable delivery snapshot in the same atomic operation.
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
    /// Queue-only policies have no recipient links.
    fn unsubscribe<'a>(&'a self, _token: &'a str) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async { Ok(false) })
    }
    fn email_unsubscribed<'a>(
        &'a self,
        _tenant: &'a TenantId,
        _recipient: &'a str,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async { Ok(false) })
    }

    /// Additional configured channel requirements, checked at acceptance and dispatch.
    fn submission_is_allowed<'a>(
        &'a self,
        _tenant: &'a TenantId,
        _request: &'a SendRequest,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async { Ok(true) })
    }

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

/// An atomically claimed job. Claiming records uncertainty before network I/O.
#[derive(Debug, Clone)]
pub struct DispatchJob {
    pub attempt: DeliveryAttempt,
    pub submission: ValidatedSubmission,
}

pub trait DispatchStore: Send + Sync {
    fn claim(&self) -> PortFuture<'_, Result<Option<DispatchJob>, StorageError>>;
    fn finish<'a>(
        &'a self,
        job: &'a DispatchJob,
        status: crate::delivery::DeliveryStatus,
        provider_message_id: Option<&'a str>,
    ) -> PortFuture<'a, Result<(), StorageError>>;
}

/// Persistent bootstrap/settings repository. Values contain configuration, not provider secrets.
pub trait SettingsStore: Send + Sync {
    fn setting<'a>(&'a self, key: &'a str) -> PortFuture<'a, Result<Option<String>, StorageError>>;
    /// Atomically seeds a missing record and returns the stored value, including on a race.
    fn seed_setting<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> PortFuture<'a, Result<String, StorageError>>;
    fn replace_setting<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> PortFuture<'a, Result<(), StorageError>>;
}

/// Tenant-owned reusable email templates.
pub trait TemplateStore: Send + Sync {
    fn template_branding<'a>(
        &'a self,
        _tenant: &'a TenantId,
    ) -> PortFuture<'a, Result<Option<crate::workspaces::Branding>, StorageError>> {
        Box::pin(async { Ok(None) })
    }

    fn list_templates<'a>(
        &'a self,
        tenant: &'a TenantId,
    ) -> PortFuture<'a, Result<Vec<crate::templates::EmailTemplate>, StorageError>>;
    fn get_template<'a>(
        &'a self,
        tenant: &'a TenantId,
        name: &'a str,
    ) -> PortFuture<'a, Result<Option<crate::templates::EmailTemplate>, StorageError>>;
    fn save_template<'a>(
        &'a self,
        tenant: &'a TenantId,
        template: &'a crate::templates::EmailTemplate,
    ) -> PortFuture<'a, Result<(), StorageError>>;
}
