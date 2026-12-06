use std::{
    collections::HashMap,
    io,
    sync::{Mutex, MutexGuard},
};

use relay360_core::{
    message::{
        AcceptedStatus, IdempotencyKey, Message, MessageKey, SendAccepted, TenantId,
        ValidatedSubmission,
    },
    ports::{Acceptance, IdempotencyCheck, MessageStore, PortFuture, StorageError},
};

/// Process-local storage for development and tests.
#[derive(Default)]
pub struct MemoryStore(Mutex<Records>);

#[derive(Default)]
struct Records {
    messages: HashMap<MessageKey, Message>,
    receipts: HashMap<String, HashMap<String, SendAccepted>>,
    dispatch_jobs: Vec<MessageKey>,
    templates: HashMap<(String, String), relay360_core::templates::EmailTemplate>,
}

impl Records {
    fn check(
        &self,
        tenant: &TenantId,
        idempotency_key: &IdempotencyKey,
        submission: &ValidatedSubmission,
    ) -> Result<IdempotencyCheck, StorageError> {
        let Some(receipt) = self
            .receipts
            .get(tenant.as_str())
            .and_then(|keys| keys.get(idempotency_key.as_str()))
        else {
            return Ok(IdempotencyCheck::Unused);
        };
        let key = MessageKey::for_tenant(tenant.clone(), &receipt.message_id)?;
        let message = self
            .messages
            .get(&key)
            .ok_or_else(|| io::Error::other("acceptance receipt has no message"))?;
        Ok(
            if message.submission().original_request() == submission.original_request() {
                IdempotencyCheck::Replayed(receipt.clone())
            } else {
                IdempotencyCheck::Conflict
            },
        )
    }
}

impl MemoryStore {
    fn records(&self) -> Result<MutexGuard<'_, Records>, StorageError> {
        self.0
            .lock()
            .map_err(|_| io::Error::other("memory store lock poisoned").into())
    }
}

impl MessageStore for MemoryStore {
    fn check_idempotency<'a>(
        &'a self,
        tenant: &'a TenantId,
        idempotency_key: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<IdempotencyCheck, StorageError>> {
        Box::pin(async move { self.records()?.check(tenant, idempotency_key, submission) })
    }

    fn accept<'a>(
        &'a self,
        key: &'a MessageKey,
        idempotency_key: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<Acceptance, StorageError>> {
        Box::pin(async move {
            let mut records = self.records()?;
            let tenant = TenantId::new(key.tenant_id())?;
            match records.check(&tenant, idempotency_key, submission)? {
                IdempotencyCheck::Replayed(response) => return Ok(Acceptance::Replayed(response)),
                IdempotencyCheck::Conflict => return Ok(Acceptance::IdempotencyConflict),
                IdempotencyCheck::Unused => {}
            }
            if records.messages.contains_key(key) {
                return Err(io::Error::other("message ID already exists").into());
            }

            let response = SendAccepted {
                message_id: key.message_id().to_owned(),
                status: AcceptedStatus::Queued,
            };
            records.messages.insert(
                key.clone(),
                Message::queued(key.clone(), submission.clone()),
            );
            records
                .receipts
                .entry(key.tenant_id().to_owned())
                .or_default()
                .insert(idempotency_key.as_str().to_owned(), response.clone());
            records.dispatch_jobs.push(key.clone());
            Ok(Acceptance::Created(response))
        })
    }

    fn get<'a>(
        &'a self,
        key: &'a MessageKey,
    ) -> PortFuture<'a, Result<Option<Message>, StorageError>> {
        Box::pin(async move { Ok(self.records()?.messages.get(key).cloned()) })
    }
}

impl relay360_core::ports::TemplateStore for MemoryStore {
    fn list_templates<'a>(
        &'a self,
        tenant: &'a TenantId,
    ) -> PortFuture<'a, Result<Vec<relay360_core::templates::EmailTemplate>, StorageError>> {
        Box::pin(async move {
            let records = self.records()?;
            let mut items: Vec<_> = records
                .templates
                .iter()
                .filter(|((t, _), _)| t == tenant.as_str())
                .map(|(_, v)| v.clone())
                .collect();
            items.sort_by(|a, b| a.name.cmp(&b.name));
            Ok(items)
        })
    }
    fn get_template<'a>(
        &'a self,
        tenant: &'a TenantId,
        name: &'a str,
    ) -> PortFuture<'a, Result<Option<relay360_core::templates::EmailTemplate>, StorageError>> {
        Box::pin(async move {
            Ok(self
                .records()?
                .templates
                .get(&(tenant.as_str().to_owned(), name.to_owned()))
                .cloned())
        })
    }
    fn save_template<'a>(
        &'a self,
        tenant: &'a TenantId,
        template: &'a relay360_core::templates::EmailTemplate,
    ) -> PortFuture<'a, Result<(), StorageError>> {
        Box::pin(async move {
            self.records()?.templates.insert(
                (tenant.as_str().to_owned(), template.name.clone()),
                template.clone(),
            );
            Ok(())
        })
    }
}
