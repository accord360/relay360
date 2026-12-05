use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use relay360_application::{Application, ApplicationError};
use relay360_core::{
    delivery::{DeliveryStatus, StatusUpdate},
    message::{
        AcceptedStatus, Channel, EmailContent, EmailPurpose, IdempotencyKey, Message, MessageKey,
        SendAccepted, SendRequest, TenantId, ValidatedSubmission,
    },
    ports::{
        Acceptance, IdempotencyCheck, MessageStore, PortFuture, PromotionalPermission,
        SendPolicyStore, StorageError,
    },
};
use tokio::sync::Barrier;

#[derive(Default)]
struct MemoryStore(Mutex<Records>);

#[derive(Default)]
struct Records {
    messages: HashMap<MessageKey, Message>,
    accepted: HashMap<(String, String), MessageKey>,
    dispatch_jobs: Vec<MessageKey>,
}

fn receipt(key: &MessageKey) -> SendAccepted {
    SendAccepted {
        message_id: key.message_id().to_owned(),
        status: AcceptedStatus::Queued,
    }
}

impl Records {
    fn check(
        &self,
        tenant: &str,
        key: &IdempotencyKey,
        submission: &ValidatedSubmission,
    ) -> IdempotencyCheck {
        match self
            .accepted
            .get(&(tenant.to_owned(), key.as_str().to_owned()))
        {
            Some(key) if self.messages[key].submission() == submission => {
                IdempotencyCheck::Replayed(receipt(key))
            }
            Some(_) => IdempotencyCheck::Conflict,
            None => IdempotencyCheck::Unused,
        }
    }
}

impl MessageStore for MemoryStore {
    fn check_idempotency<'a>(
        &'a self,
        tenant: &'a TenantId,
        idempotency_key: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<IdempotencyCheck, StorageError>> {
        Box::pin(async move {
            Ok(self
                .0
                .lock()
                .unwrap()
                .check(tenant.as_str(), idempotency_key, submission))
        })
    }

    fn accept<'a>(
        &'a self,
        key: &'a MessageKey,
        idempotency_key: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<Acceptance, StorageError>> {
        Box::pin(async move {
            let mut records = self.0.lock().unwrap();
            match records.check(key.tenant_id(), idempotency_key, submission) {
                IdempotencyCheck::Replayed(response) => return Ok(Acceptance::Replayed(response)),
                IdempotencyCheck::Conflict => return Ok(Acceptance::IdempotencyConflict),
                IdempotencyCheck::Unused => {}
            }
            assert!(!records.messages.contains_key(key));
            records.messages.insert(
                key.clone(),
                Message::queued(key.clone(), submission.clone()),
            );
            records.accepted.insert(
                (
                    key.tenant_id().to_owned(),
                    idempotency_key.as_str().to_owned(),
                ),
                key.clone(),
            );
            records.dispatch_jobs.push(key.clone());
            Ok(Acceptance::Created(receipt(key)))
        })
    }

    fn get<'a>(
        &'a self,
        key: &'a MessageKey,
    ) -> PortFuture<'a, Result<Option<Message>, StorageError>> {
        Box::pin(async move { Ok(self.0.lock().unwrap().messages.get(key).cloned()) })
    }
}

#[derive(Default)]
struct Policy {
    disabled: AtomicBool,
    concurrent_sends: Option<Barrier>,
}

impl SendPolicyStore for Policy {
    fn sender_is_enabled<'a>(
        &'a self,
        tenant: &'a TenantId,
        sender_id: &'a str,
        channel: Channel,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async move {
            if let Some(barrier) = &self.concurrent_sends {
                barrier.wait().await;
            }
            Ok(!self.disabled.load(Ordering::Relaxed)
                && ((tenant.as_str() == "alpha" && sender_id == "alpha-mail")
                    || (tenant.as_str() == "beta" && sender_id == "beta-mail"))
                && channel == Channel::Email)
        })
    }

    fn promotional_permission<'a>(
        &'a self,
        _tenant: &'a TenantId,
        recipient: &'a str,
    ) -> PortFuture<'a, Result<PromotionalPermission, StorageError>> {
        Box::pin(async move {
            Ok(match recipient {
                "consented@example.test" => PromotionalPermission::Consented,
                "unsubscribed@example.test" => PromotionalPermission::Suppressed,
                _ => PromotionalPermission::NoConsent,
            })
        })
    }
}

fn email(tenant: &TenantId, to: &str, purpose: EmailPurpose) -> SendRequest {
    SendRequest::Email {
        sender_id: format!("{}-mail", tenant.as_str()),
        to: to.to_owned(),
        purpose,
        subject: "Welcome".to_owned(),
        content: EmailContent::Text {
            body: "Your message".to_owned(),
        },
    }
}

#[tokio::test]
async fn replays_original_acceptance_even_after_status_and_policy_change() {
    let store = Arc::new(MemoryStore::default());
    let policy = Arc::new(Policy::default());
    let app = Application::new(store.clone(), policy.clone());
    let tenant = TenantId::new("alpha").unwrap();
    let request = email(&tenant, "buyer@example.test", EmailPurpose::Transactional);

    let accepted = app
        .send_message(&tenant, "same", request.clone())
        .await
        .unwrap();
    let key = MessageKey::for_tenant(tenant.clone(), accepted.message_id.clone()).unwrap();
    store
        .0
        .lock()
        .unwrap()
        .messages
        .get_mut(&key)
        .unwrap()
        .apply(StatusUpdate::Delivered);
    policy.disabled.store(true, Ordering::Relaxed);

    let replay = app.send_message(&tenant, "same", request).await.unwrap();
    assert_eq!(replay, accepted);
    assert_eq!(store.0.lock().unwrap().dispatch_jobs.len(), 1);
    assert_eq!(
        app.get_message(&tenant, &accepted.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::Delivered
    );
}

#[tokio::test]
async fn isolates_tenant_reads_senders_and_idempotency_keys() {
    let store = Arc::new(MemoryStore::default());
    let app = Application::new(store.clone(), Arc::new(Policy::default()));
    let alpha = TenantId::new("alpha").unwrap();
    let beta = TenantId::new("beta").unwrap();
    let alpha_request = email(&alpha, "buyer@example.test", EmailPurpose::Transactional);
    let first = app
        .send_message(&alpha, "same", alpha_request.clone())
        .await
        .unwrap();

    assert!(matches!(
        app.get_message(&beta, &first.message_id).await,
        Err(ApplicationError::MessageNotFound)
    ));
    assert!(matches!(
        app.send_message(&beta, "same", alpha_request).await,
        Err(ApplicationError::SenderUnavailable)
    ));
    let second = app
        .send_message(
            &beta,
            "same",
            email(&beta, "buyer@example.test", EmailPurpose::Transactional),
        )
        .await
        .unwrap();
    assert_ne!(first.message_id, second.message_id);

    let changed = email(&alpha, "other@example.test", EmailPurpose::Transactional);
    assert!(matches!(
        app.send_message(&alpha, "same", changed).await,
        Err(ApplicationError::IdempotencyConflict)
    ));
    assert_eq!(store.0.lock().unwrap().dispatch_jobs.len(), 2);
}

#[tokio::test]
async fn checks_promotional_consent_and_rejects_invalid_submissions_before_queueing() {
    let store = Arc::new(MemoryStore::default());
    let app = Application::new(store.clone(), Arc::new(Policy::default()));
    let tenant = TenantId::new("alpha").unwrap();
    let promo = |to| email(&tenant, to, EmailPurpose::Promotional);

    assert!(matches!(
        app.send_message(&tenant, "promo", promo("buyer@example.test"))
            .await,
        Err(ApplicationError::PromotionalConsentRequired)
    ));
    assert!(matches!(
        app.send_message(&tenant, "promo", promo("unsubscribed@example.test"))
            .await,
        Err(ApplicationError::RecipientSuppressed)
    ));
    assert!(matches!(
        app.send_message(&tenant, "promo", promo("not-an-address"))
            .await,
        Err(ApplicationError::InvalidRequest(_))
    ));
    assert!(matches!(
        app.send_message(&tenant, "empty key", promo("consented@example.test"))
            .await,
        Err(ApplicationError::InvalidRequest(_))
    ));
    assert!(store.0.lock().unwrap().dispatch_jobs.is_empty());
    assert!(
        app.send_message(&tenant, "promo", promo("consented@example.test"))
            .await
            .is_ok()
    );
    assert_eq!(store.0.lock().unwrap().dispatch_jobs.len(), 1);
}

#[tokio::test]
async fn concurrent_replays_queue_only_one_job() {
    let store = Arc::new(MemoryStore::default());
    let policy = Arc::new(Policy {
        concurrent_sends: Some(Barrier::new(2)),
        ..Policy::default()
    });
    let app = Application::new(store.clone(), policy);
    let tenant = TenantId::new("alpha").unwrap();
    let request = email(&tenant, "buyer@example.test", EmailPurpose::Transactional);
    let (first, second) = tokio::join!(
        app.send_message(&tenant, "concurrent", request.clone()),
        app.send_message(&tenant, "concurrent", request),
    );
    assert_eq!(first.unwrap(), second.unwrap());
    assert_eq!(store.0.lock().unwrap().dispatch_jobs.len(), 1);
}
