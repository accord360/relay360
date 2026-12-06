use relay360_adapters::outgoing::repositories::MemoryStore;
use relay360_application::{Application, ApplicationError};
use relay360_core::{
    message::{Channel, EmailContent, MessageKey, SendRequest, TenantId},
    ports::{
        MessageStore, PortFuture, PromotionalPermission, SendPolicyStore, StorageError,
        TemplateStore,
    },
    templates::{EmailTemplate, TemplateFormat},
};
use std::{
    collections::BTreeMap,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
struct Policy;
impl SendPolicyStore for Policy {
    fn sender_is_enabled<'a>(
        &'a self,
        _: &'a TenantId,
        _: &'a str,
        _: Channel,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async { Ok(true) })
    }
    fn promotional_permission<'a>(
        &'a self,
        _: &'a TenantId,
        _: &'a str,
    ) -> PortFuture<'a, Result<PromotionalPermission, StorageError>> {
        Box::pin(async { Ok(PromotionalPermission::NoConsent) })
    }
}
struct Templates {
    store: Arc<MemoryStore>,
    fail: AtomicBool,
}
impl TemplateStore for Templates {
    fn list_templates<'a>(
        &'a self,
        t: &'a TenantId,
    ) -> PortFuture<'a, Result<Vec<EmailTemplate>, StorageError>> {
        self.store.list_templates(t)
    }
    fn save_template<'a>(
        &'a self,
        t: &'a TenantId,
        v: &'a EmailTemplate,
    ) -> PortFuture<'a, Result<(), StorageError>> {
        self.store.save_template(t, v)
    }
    fn get_template<'a>(
        &'a self,
        t: &'a TenantId,
        n: &'a str,
    ) -> PortFuture<'a, Result<Option<EmailTemplate>, StorageError>> {
        Box::pin(async move {
            if self.fail.load(Ordering::Relaxed) {
                Err(std::io::Error::other("fixture unavailable").into())
            } else {
                self.store.get_template(t, n).await
            }
        })
    }
}
#[tokio::test]
async fn snapshots_original_content_and_replays_without_reading_changed_or_unavailable_template() {
    let store = Arc::new(MemoryStore::default());
    let templates = Arc::new(Templates {
        store: store.clone(),
        fail: AtomicBool::new(false),
    });
    let app = Application::new(store.clone(), Arc::new(Policy)).with_templates(templates.clone());
    let tenant = TenantId::new("alpha").unwrap();
    let mut template = EmailTemplate {
        name: "welcome".into(),
        subject: "Hello {{name}}".into(),
        format: TemplateFormat::Text,
        body: "Original {{name}}".into(),
    };
    app.save_template(&tenant, template.clone()).await.unwrap();
    let request:SendRequest=serde_json::from_value(serde_json::json!({"channel":"email","sender_id":"mail","to":"buyer@example.test","purpose":"transactional","content":{"type":"saved_template","name":"welcome","values":{"name":"Alex"}}})).unwrap();
    let receipt = app
        .send_message(&tenant, "once", request.clone())
        .await
        .unwrap();
    template.body = "Changed {{name}}".into();
    app.save_template(&tenant, template).await.unwrap();
    let key = MessageKey::for_tenant(tenant.clone(), &receipt.message_id).unwrap();
    let message = store.get(&key).await.unwrap().unwrap();
    assert_eq!(message.submission().original_request(), &request);
    let SendRequest::Email {
        subject, content, ..
    } = message.submission().request()
    else {
        panic!()
    };
    assert_eq!(subject, "Hello Alex");
    assert_eq!(
        content,
        &EmailContent::Text {
            body: "Original Alex".into()
        }
    );
    assert_eq!(
        app.send_message(&tenant, "once", request.clone())
            .await
            .unwrap(),
        receipt
    );
    templates.fail.store(true, Ordering::Relaxed);
    assert_eq!(
        app.send_message(&tenant, "once", request.clone())
            .await
            .unwrap(),
        receipt
    );
    assert!(matches!(
        app.send_message(&tenant, "fresh", request.clone()).await,
        Err(ApplicationError::Unavailable(_))
    ));
    templates.fail.store(false, Ordering::Relaxed);
    let accepted = app.send_message(&tenant, "fresh", request).await.unwrap();
    assert_ne!(accepted, receipt);
    let message = store
        .get(&MessageKey::for_tenant(tenant, accepted.message_id).unwrap())
        .await
        .unwrap()
        .unwrap();
    let SendRequest::Email { content, .. } = message.submission().request() else {
        panic!()
    };
    assert_eq!(
        content,
        &EmailContent::Text {
            body: "Changed Alex".into()
        }
    );
}
#[test]
fn empty_rendered_body_is_invalid() {
    let template = EmailTemplate {
        name: "blank".into(),
        subject: "Subject".into(),
        format: TemplateFormat::Text,
        body: "{{value}}".into(),
    };
    assert!(
        template
            .render(&BTreeMap::from([("value".into(), "".into())]))
            .is_err()
    );
}
