//! Application use cases shared by Relay360's entry points.

mod error;
mod policy;

use std::sync::Arc;

use relay360_core::{
    message::{
        IdempotencyKey, MessageKey, MessageStatus, SendAccepted, SendRequest, TenantId,
        ValidatedSubmission,
    },
    ports::{Acceptance, IdempotencyCheck, MessageStore, SendPolicyStore},
};

pub use error::ApplicationError;

pub struct Application {
    messages: Arc<dyn MessageStore>,
    policy: Arc<dyn SendPolicyStore>,
}

impl Application {
    pub fn new(messages: Arc<dyn MessageStore>, policy: Arc<dyn SendPolicyStore>) -> Self {
        Self { messages, policy }
    }

    /// Submits a new message or returns the original acceptance for a replay.
    /// The API supplies the authenticated tenant independently of the request body.
    pub async fn send_message(
        &self,
        tenant: &TenantId,
        idempotency_key: &str,
        request: SendRequest,
    ) -> Result<SendAccepted, ApplicationError> {
        let idempotency_key = IdempotencyKey::new(idempotency_key)?;
        let submission = ValidatedSubmission::try_from(request)?;
        match self
            .messages
            .check_idempotency(tenant, &idempotency_key, &submission)
            .await?
        {
            IdempotencyCheck::Replayed(response) => return Ok(response),
            IdempotencyCheck::Conflict => return Err(ApplicationError::IdempotencyConflict),
            IdempotencyCheck::Unused => {}
        }

        policy::check(self.policy.as_ref(), tenant, submission.request()).await?;

        let mut random = [0; 16];
        getrandom::fill(&mut random)
            .map_err(|error| ApplicationError::Unavailable(Box::new(error)))?;
        let message_id = format!("msg_{:032x}", u128::from_be_bytes(random));
        let key = MessageKey::for_tenant(tenant.clone(), message_id)?;
        match self
            .messages
            .accept(&key, &idempotency_key, &submission)
            .await?
        {
            Acceptance::Created(response) | Acceptance::Replayed(response) => Ok(response),
            Acceptance::IdempotencyConflict => Err(ApplicationError::IdempotencyConflict),
        }
    }

    pub async fn get_message(
        &self,
        tenant: &TenantId,
        message_id: &str,
    ) -> Result<MessageStatus, ApplicationError> {
        let key = MessageKey::for_tenant(tenant.clone(), message_id)?;
        let message = self
            .messages
            .get(&key)
            .await?
            .filter(|message| message.key() == &key)
            .ok_or(ApplicationError::MessageNotFound)?;
        Ok(MessageStatus::from(&message))
    }
}
