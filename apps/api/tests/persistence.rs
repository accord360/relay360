//! PostgreSQL bootstrap state and conservative recovery without external provider sends.
mod common;
use relay360_adapters::{
    ApiKeys,
    outgoing::{
        providers::{ChannelAvailability, ConfiguredProviders, import_policy},
        repositories::PostgresStore,
    },
};
use relay360_application::Application;
use relay360_core::{
    delivery::DeliveryStatus,
    message::{MessageKey, SendRequest, TenantId},
    ports::{DispatchStore, SettingsStore},
};
use relay360_runtime::Dispatcher;
use serde_json::{Value, json};
use std::{path::Path, sync::Arc};
use tempfile::TempDir;

fn seed(path: &Path) {
    std::fs::write(path, include_str!("fixtures/multichannel-policy.json")).unwrap();
}
fn sms() -> SendRequest {
    serde_json::from_value(
        json!({"channel":"sms","sender_id":"local-sms","to":"+15555550101","body":"Fixture only"}),
    )
    .unwrap()
}
fn promo() -> SendRequest {
    serde_json::from_value(json!({"channel":"email","sender_id":"local-email","to":"buyer@example.test","purpose":"promotional","subject":"Fixture","content":{"type":"text","body":"Demo"}})).unwrap()
}
async fn open(
    db: &str,
    bootstrap: &Path,
) -> (Arc<PostgresStore>, Arc<ConfiguredProviders>, Application) {
    let store = Arc::new(PostgresStore::connect(db).await.unwrap());
    let mut keys = ApiKeys::default();
    keys.register_persistent(
        store.as_ref(),
        TenantId::new("local").unwrap(),
        "persistent-test-key",
    )
    .await
    .unwrap();
    let providers = Arc::new(
        ConfiguredProviders::from_database_with_channels(
            store.clone(),
            bootstrap,
            true,
            ChannelAvailability {
                sms: true,
                whatsapp: true,
            },
        )
        .await
        .unwrap(),
    );
    let app = Application::new(store.clone(), providers.clone());
    (store, providers, app)
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn closes_all_connections_then_recovers_receipt_queue_status_and_simulated_provider_id() {
    let dir = TempDir::new().unwrap();
    let db = common::database_url().await;
    let policy = dir.path().join("seed.json");
    seed(&policy);
    let tenant = TenantId::new("local").unwrap();
    let receipt = {
        let (_, _, app) = open(&db, &policy).await;
        app.send_message(&tenant, "persist", sms()).await.unwrap()
    };
    // The seed file is no longer needed once policy has been persisted.
    std::fs::remove_file(&policy).unwrap();
    {
        let (store, providers, app) = open(&db, &policy).await;
        assert_eq!(
            app.send_message(&tenant, "persist", sms()).await.unwrap(),
            receipt
        );
        assert_eq!(
            app.get_message(&tenant, &receipt.message_id)
                .await
                .unwrap()
                .status,
            DeliveryStatus::Queued
        );
        let dispatcher = Dispatcher::new(store, providers.clone(), providers);
        assert!(dispatcher.dispatch_one().await.unwrap());
    }
    let (store, _, app) = open(&db, &policy).await;
    assert_eq!(
        app.get_message(&tenant, &receipt.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::Submitted
    );
    assert!(store.claim().await.unwrap().is_none());
    let connection = common::client(&db).await;
    let provider_id: String = connection
        .query_one(
            "SELECT provider_id FROM messages WHERE id=$1",
            &[&receipt.message_id],
        )
        .await
        .unwrap()
        .get(0);
    assert!(provider_id.starts_with("simulated_"));
    let identity = store.setting("api_identity").await.unwrap().unwrap();
    assert!(identity.contains("local"));
    assert!(!identity.contains("persistent-test-key"));
    let mut changed = sms();
    if let SendRequest::Sms { body, .. } = &mut changed {
        *body = "changed".into()
    }
    assert!(app.send_message(&tenant, "persist", changed).await.is_err());
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn imported_policy_survives_restart_and_suppresses_already_queued_promotion() {
    let dir = TempDir::new().unwrap();
    let db = common::database_url().await;
    let policy = dir.path().join("seed.json");
    seed(&policy);
    let tenant = TenantId::new("local").unwrap();
    let receipt = {
        let (_, _, app) = open(&db, &policy).await;
        app.send_message(&tenant, "promotion", promo())
            .await
            .unwrap()
    };
    {
        let store = PostgresStore::connect(&db).await.unwrap();
        let mut updated: Value =
            serde_json::from_str(&store.setting("delivery_policy").await.unwrap().unwrap())
                .unwrap();
        updated["permissions"][0]["suppressed"] = json!(true);
        let update = dir.path().join("update.json");
        std::fs::write(&update, updated.to_string()).unwrap();
        import_policy(&store, &update).await.unwrap();
        std::fs::write(&update, "malformed").unwrap();
        assert!(import_policy(&store, &update).await.is_err());
        assert_eq!(
            serde_json::from_str::<Value>(
                &store.setting("delivery_policy").await.unwrap().unwrap()
            )
            .unwrap(),
            updated
        );
    }
    // Original bootstrap still permits the recipient; it must never overwrite database policy.
    let (store, providers, app) = open(&db, &policy).await;
    let dispatcher = Dispatcher::new(store, providers.clone(), providers);
    dispatcher.dispatch_one().await.unwrap();
    assert_eq!(
        app.get_message(&tenant, &receipt.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::Suppressed
    );
    assert!(
        app.send_message(&tenant, "new-promotion", promo())
            .await
            .is_err()
    );
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn interrupted_claim_remains_unknown_after_all_connections_close() {
    let dir = TempDir::new().unwrap();
    let db = common::database_url().await;
    let policy = dir.path().join("seed.json");
    seed(&policy);
    let tenant = TenantId::new("local").unwrap();
    let receipt = {
        let (store, _, app) = open(&db, &policy).await;
        let r = app
            .send_message(&tenant, "interrupted", sms())
            .await
            .unwrap();
        store.claim().await.unwrap().unwrap();
        r
    };
    let (store, providers, app) = open(&db, &policy).await;
    let dispatcher = Dispatcher::new(store, providers.clone(), providers);
    assert!(!dispatcher.dispatch_one().await.unwrap());
    assert_eq!(
        app.get_message(&tenant, &receipt.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::DeliveryUnknown
    );
    assert_eq!(
        app.send_message(&tenant, "interrupted", sms())
            .await
            .unwrap(),
        receipt
    );
    assert!(
        app.get_message(&TenantId::new("other").unwrap(), &receipt.message_id)
            .await
            .is_err()
    );
    assert_eq!(
        MessageKey::for_tenant(tenant, &receipt.message_id)
            .unwrap()
            .message_id(),
        receipt.message_id
    );
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn persistent_identity_rejects_mismatched_tenant_or_key_without_changing_saved_state() {
    let db = common::database_url().await;
    let stored = {
        let store = PostgresStore::connect(&db).await.unwrap();
        ApiKeys::default()
            .register_persistent(
                &store,
                TenantId::new("local").unwrap(),
                "persistent-test-key",
            )
            .await
            .unwrap();
        store.setting("api_identity").await.unwrap().unwrap()
    };
    let store = PostgresStore::connect(&db).await.unwrap();
    for (tenant, key) in [("other", "persistent-test-key"), ("local", "changed-key")] {
        let mut keys = ApiKeys::default();
        assert!(
            keys.register_persistent(&store, TenantId::new(tenant).unwrap(), key)
                .await
                .is_err()
        );
        assert!(keys.authenticate(&format!("Bearer {key}")).is_none());
    }
    assert_eq!(
        store.setting("api_identity").await.unwrap().unwrap(),
        stored
    );
    let mut keys = ApiKeys::default();
    keys.register_persistent(
        &store,
        TenantId::new("local").unwrap(),
        "persistent-test-key",
    )
    .await
    .unwrap();
    assert_eq!(
        keys.authenticate("Bearer persistent-test-key")
            .unwrap()
            .as_str(),
        "local"
    );
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn simulation_policy_cannot_construct_a_live_gateway_and_operator_import_uses_same_database()
{
    let dir = TempDir::new().unwrap();
    let db = common::database_url().await;
    let policy = dir.path().join("seed.json");
    seed(&policy);
    let result = std::process::Command::new(env!("CARGO_BIN_EXE_relay360-api"))
        .arg("--import-policy")
        .arg(&policy)
        .env("RELAY360_DATABASE_URL", &db)
        .output()
        .unwrap();
    assert!(result.status.success());
    let store = Arc::new(PostgresStore::connect(&db).await.unwrap());
    assert!(store.setting("delivery_policy").await.unwrap().is_some());
    let error = ConfiguredProviders::from_database(store, &policy, false)
        .await
        .err()
        .unwrap();
    assert!(error.to_string().contains("simulation-only"));
}
