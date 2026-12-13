//! Conservative background dispatch, independent of HTTP and provider implementations.
use relay360_application::{ApplicationError, check_send_policy};
use relay360_core::{
    delivery::{DeliveryStatus, SubmissionOutcome},
    message::TenantId,
    ports::{ChannelGateway, DispatchStore, SendPolicyStore, StorageError},
};
use std::sync::Arc;

pub struct Dispatcher {
    store: Arc<dyn DispatchStore>,
    policy: Arc<dyn SendPolicyStore>,
    gateway: Arc<dyn ChannelGateway>,
}

impl Dispatcher {
    pub fn new(
        store: Arc<dyn DispatchStore>,
        policy: Arc<dyn SendPolicyStore>,
        gateway: Arc<dyn ChannelGateway>,
    ) -> Self {
        Self {
            store,
            policy,
            gateway,
        }
    }

    /// Claims at most one job. A crashed/cancelled attempt remains unknown, never auto-retried.
    pub async fn dispatch_one(&self) -> Result<bool, StorageError> {
        let Some(job) = self.store.claim().await? else {
            return Ok(false);
        };
        let tenant = TenantId::new(job.attempt.message_key.tenant_id())?;
        let policy =
            check_send_policy(self.policy.as_ref(), &tenant, job.submission.request()).await;
        let (status, provider_id) = match policy {
            Err(ApplicationError::Unavailable(error)) => {
                // No provider call has started: it is safe to release this claim.
                self.store
                    .finish(&job, DeliveryStatus::Queued, None)
                    .await?;
                return Err(error);
            }
            Err(_) => (DeliveryStatus::Suppressed, None),
            Ok(()) => match self.gateway.submit(&job.attempt, &job.submission).await {
                SubmissionOutcome::Suppressed => (DeliveryStatus::Suppressed, None),
                SubmissionOutcome::Accepted {
                    provider_message_id,
                } => (DeliveryStatus::Submitted, Some(provider_message_id)),
                SubmissionOutcome::RejectedPermanent | SubmissionOutcome::RejectedRetryable => {
                    (DeliveryStatus::Failed, None)
                }
                SubmissionOutcome::AcceptanceUnknown => (DeliveryStatus::DeliveryUnknown, None),
            },
        };
        self.store
            .finish(&job, status, provider_id.as_deref())
            .await?;
        Ok(true)
    }
}
