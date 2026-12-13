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

/// The same policy gate is used by acceptance and background dispatch.
pub async fn check_send_policy(
    store: &dyn SendPolicyStore,
    tenant: &TenantId,
    request: &SendRequest,
) -> Result<(), ApplicationError> {
    policy::check(store, tenant, request).await
}

pub struct Application {
    messages: Arc<dyn MessageStore>,
    policy: Arc<dyn SendPolicyStore>,
    templates: Option<Arc<dyn relay360_core::ports::TemplateStore>>,
}

impl Application {
    pub fn new(messages: Arc<dyn MessageStore>, policy: Arc<dyn SendPolicyStore>) -> Self {
        Self {
            messages,
            policy,
            templates: None,
        }
    }

    pub async fn unsubscribe(&self, token: &str) -> Result<bool, ApplicationError> {
        Ok(self.policy.unsubscribe(token).await?)
    }

    pub fn with_templates(
        mut self,
        templates: Arc<dyn relay360_core::ports::TemplateStore>,
    ) -> Self {
        self.templates = Some(templates);
        self
    }

    fn template_store(&self) -> Result<&dyn relay360_core::ports::TemplateStore, ApplicationError> {
        self.templates.as_deref().ok_or_else(|| {
            ApplicationError::Unavailable(
                std::io::Error::other("template storage not configured").into(),
            )
        })
    }
    pub async fn list_templates(
        &self,
        tenant: &TenantId,
    ) -> Result<Vec<relay360_core::templates::EmailTemplate>, ApplicationError> {
        Ok(self.template_store()?.list_templates(tenant).await?)
    }
    pub async fn save_template(
        &self,
        tenant: &TenantId,
        template: relay360_core::templates::EmailTemplate,
    ) -> Result<(), ApplicationError> {
        template.validate()?;
        Ok(self
            .template_store()?
            .save_template(tenant, &template)
            .await?)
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

        let submission = if let SendRequest::Email {
            sender_id,
            to,
            purpose,
            content: relay360_core::message::EmailContent::SavedTemplate { name, values },
            ..
        } = submission.request()
        {
            if *purpose != relay360_core::message::EmailPurpose::Transactional {
                return Err(relay360_core::message::ValidationError {
                    field: "purpose",
                    reason: "saved templates require transactional email",
                }
                .into());
            }
            let template = self
                .template_store()?
                .get_template(tenant, name)
                .await?
                .ok_or(ApplicationError::TemplateNotFound)?;
            let mut rendered = template.render(values)?;
            if let Some(branding) = self.template_store()?.template_branding(tenant).await? {
                branding.apply(&mut rendered)?;
            }
            let request = SendRequest::Email {
                sender_id: sender_id.clone(),
                to: to.clone(),
                purpose: *purpose,
                subject: rendered.subject,
                content: rendered.content,
            };
            submission.with_rendered(request)?
        } else {
            submission
        };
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
