//! Loopback HTTP with isolated PostgreSQL schemas; no external provider sends.
mod common;
use axum::{
    Router,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode, Uri},
    response::IntoResponse,
    routing::post,
};
use relay360_adapters::ApiKeys;
use relay360_adapters::outgoing::providers::{
    ChannelAvailability, ConfiguredProviders, Credentials, Endpoints,
};
use relay360_adapters::outgoing::repositories::PostgresStore;
use relay360_application::Application;
use relay360_core::{
    delivery::DeliveryStatus,
    message::{SendRequest, TenantId},
    ports::{DispatchStore, MessageStore, SettingsStore},
};
use relay360_runtime::Dispatcher;
use relay360_sdk::{Client, Error};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    sync::{Arc, Mutex},
};
use tempfile::TempDir;

struct Secrets;
impl Credentials for Secrets {
    fn resolve(&self, _: &str) -> Option<String> {
        Some("fixture-secret".into())
    }
}
#[derive(Clone)]
struct Captured {
    path: String,
    headers: HeaderMap,
    body: Bytes,
}
#[derive(Default)]
struct ProviderState {
    requests: Mutex<Vec<Captured>>,
    override_reply: Mutex<Option<(u16, Value)>>,
}
async fn provider(
    State(state): State<Arc<ProviderState>>,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> axum::response::Response {
    state.requests.lock().unwrap().push(Captured {
        path: uri.path().into(),
        headers,
        body,
    });
    if let Some((status, body)) = state.override_reply.lock().unwrap().clone() {
        return (StatusCode::from_u16(status).unwrap(), axum::Json(body)).into_response();
    }
    if uri.path() == "/sendgrid" {
        (StatusCode::ACCEPTED, [("x-message-id", "sg-fixture")], "").into_response()
    } else if uri.path() == "/gupshup" {
        (
            StatusCode::ACCEPTED,
            axum::Json(json!({"status":"submitted","messageId":"wa-fixture"})),
        )
            .into_response()
    } else {
        (
            StatusCode::CREATED,
            axum::Json(json!({"sid":"SMfixture","status":"queued"})),
        )
            .into_response()
    }
}
struct Server {
    url: String,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for Server {
    fn drop(&mut self) {
        self.task.abort();
    }
}
async fn serve(router: Router) -> Server {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    Server { url, task }
}
fn configuration() -> Value {
    json!({"senders":[
        {"tenant":"alpha","id":"mail","verified":true,"provider":{"type":"sendgrid","api_key_env":"SG_TEST","from":"sender@example.test","unsubscribe_group_id":42,
            "templates":{"welcome":{"id":"d-fixture","parameters":["name"],"has_unsubscribe_link":true,"has_relay360_unsubscribe_link":true}}}},
        {"tenant":"alpha","id":"wa","verified":true,"provider":{"type":"gupshup","api_key_env":"WA_TEST","source":"+15555550100","app_name":"FixtureApp","templates":{
            "order":{"id":"utility-id","category":"utility","approved":true,"parameters":["z_order","a_name"]},
            "otp":{"id":"auth-id","category":"authentication","approved":true,"parameters":["code"]},
            "sale":{"id":"marketing-id","category":"marketing","approved":true,"parameters":["offer"]}}}},
        {"tenant":"alpha","id":"sms","verified":true,"provider":{"type":"twilio","account_sid":"AC00000000000000000000000000000000","auth_token_env":"SMS_TEST","from":"+15555550100"}}
    ],"permissions":[
        {"tenant":"alpha","channel":"email","recipient":"buyer@example.test","consented":true,"promotional":true},
        {"tenant":"alpha","channel":"whatsapp","recipient":"+15555550101","consented":true,"promotional":true}
    ]})
}
struct Harness {
    _dir: TempDir,
    config_path: std::path::PathBuf,
    database: String,
    state: Arc<ProviderState>,
    _provider: Server,
    api: Server,
    providers: Arc<ConfiguredProviders>,
    store: Arc<PostgresStore>,
    dispatcher: Dispatcher,
}
impl Harness {
    async fn new() -> Self {
        let dir = TempDir::new().unwrap();
        let config_path = dir.path().join("delivery.json");
        let database = common::database_url().await;
        std::fs::write(&config_path, configuration().to_string()).unwrap();
        let state = Arc::new(ProviderState::default());
        let provider_server = serve(
            Router::new()
                .fallback(post(provider))
                .with_state(state.clone()),
        )
        .await;
        let store = Arc::new(PostgresStore::connect(&database).await.unwrap());
        let providers = Arc::new(
            ConfiguredProviders::with_credentials_and_channels(
                &config_path,
                Endpoints {
                    sendgrid: format!("{}/sendgrid", provider_server.url),
                    gupshup: format!("{}/gupshup", provider_server.url),
                    twilio: format!("{}/twilio/", provider_server.url),
                },
                Arc::new(Secrets),
                ChannelAvailability {
                    sms: true,
                    whatsapp: true,
                },
            )
            .unwrap()
            .with_workspace_store(store.clone())
            .with_unsubscribe_origin("https://mail.example.test")
            .unwrap(),
        );
        let app = Arc::new(
            Application::new(store.clone(), providers.clone()).with_templates(store.clone()),
        );
        let dispatcher = Dispatcher::new(store.clone(), providers.clone(), providers.clone());
        let mut keys = ApiKeys::default();
        keys.register(TenantId::new("alpha").unwrap(), "alpha-key")
            .unwrap();
        keys.register(TenantId::new("beta").unwrap(), "beta-key")
            .unwrap();
        let api = serve(relay360_api::router(app, keys)).await;
        Self {
            _dir: dir,
            config_path,
            database,
            state,
            _provider: provider_server,
            api,
            providers,
            store,
            dispatcher,
        }
    }
    fn client(&self) -> Client {
        Client::new(&self.api.url, "alpha-key").unwrap()
    }
    fn update(&self, config: Value) {
        std::fs::write(&self.config_path, config.to_string()).unwrap();
    }
}
fn cases() -> Vec<Value> {
    let email = |purpose, content| json!({"channel":"email","sender_id":"mail","to":"buyer@example.test","purpose":purpose,"subject":"Hello","content":content});
    let wa = |template, params| json!({"channel":"whatsapp","sender_id":"wa","to":"+15555550101","template_id":template,"parameters":params});
    vec![
        email("transactional", json!({"type":"text","body":"Hello text"})),
        email(
            "transactional",
            json!({"type":"html","body":"<b>Hello</b>"}),
        ),
        email(
            "transactional",
            json!({"type":"template","template_id":"welcome","parameters":{"name":"Ada"}}),
        ),
        email("promotional", json!({"type":"text","body":"Hello offer"})),
        email("promotional", json!({"type":"html","body":"<b>Offer</b>"})),
        email(
            "promotional",
            json!({"type":"template","template_id":"welcome","parameters":{"name":"Ada"}}),
        ),
        wa("order", json!({"a_name":"Ada","z_order":"42"})),
        wa("otp", json!({"code":"123456"})),
        wa("sale", json!({"offer":"20%"})),
        json!({"channel":"sms","sender_id":"sms","to":"+15555550101","body":"Hello SMS"}),
    ]
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn direct_http_and_sdk_cover_every_send_path_and_preserve_receipts() {
    let h = Harness::new().await;
    let client = h.client();
    for mode in ["http", "sdk"] {
        for (index, payload) in cases().into_iter().enumerate() {
            let key = format!("{mode}-{index}");
            let request: SendRequest = serde_json::from_value(payload.clone()).unwrap();
            let accepted = if mode == "sdk" {
                client.messages().send(request.clone(), &key).await.unwrap()
            } else {
                let response = reqwest::Client::new()
                    .post(format!("{}/v1/messages", h.api.url))
                    .bearer_auth("alpha-key")
                    .header("Idempotency-Key", &key)
                    .json(&payload)
                    .send()
                    .await
                    .unwrap();
                assert_eq!(response.status(), 202);
                response.json().await.unwrap()
            };
            assert!(h.dispatcher.dispatch_one().await.unwrap());
            let status = client.messages().get(&accepted.message_id).await.unwrap();
            assert_eq!(status.status, DeliveryStatus::Submitted);
            assert_eq!(
                client.messages().send(request, &key).await.unwrap(),
                accepted
            );
            assert!(!h.dispatcher.dispatch_one().await.unwrap());
        }
    }
    let requests = h.state.requests.lock().unwrap().clone();
    assert_eq!(requests.len(), 20);
    let email: Value = serde_json::from_slice(&requests[0].body).unwrap();
    assert_eq!(
        requests[0].headers["authorization"],
        "Bearer fixture-secret"
    );
    assert_eq!(email["from"]["email"], "sender@example.test");
    assert_eq!(email["content"][0]["type"], "text/plain");
    assert_eq!(email["subject"], "Hello");
    assert!(email.get("asm").is_none());
    let promo: Value = serde_json::from_slice(&requests[3].body).unwrap();
    assert_eq!(promo["asm"]["group_id"], 42);
    assert!(
        promo["content"][0]["value"]
            .as_str()
            .unwrap()
            .contains("https://mail.example.test/v1/unsubscribe/")
    );
    let template: Value = serde_json::from_slice(&requests[2].body).unwrap();
    assert_eq!(template["template_id"], "d-fixture");
    assert!(
        template["personalizations"][0]["dynamic_template_data"]["relay360_unsubscribe_url"]
            .as_str()
            .unwrap()
            .starts_with("https://mail.example.test/v1/unsubscribe/")
    );
    assert_eq!(
        template["personalizations"][0]["dynamic_template_data"]["name"],
        "Ada"
    );
    assert_eq!(
        template["personalizations"][0]["dynamic_template_data"]["subject"],
        "Hello"
    );
    for (index, id, params) in [
        (6, "utility-id", json!(["42", "Ada"])),
        (7, "auth-id", json!(["123456", "123456"])),
        (8, "marketing-id", json!(["20%"])),
    ] {
        assert_eq!(requests[index].headers["apikey"], "fixture-secret");
        let form: BTreeMap<String, String> =
            serde_urlencoded::from_bytes(&requests[index].body).unwrap();
        assert_eq!(form["source"], "15555550100");
        assert_eq!(form["destination"], "15555550101");
        assert_eq!(form["src.name"], "FixtureApp");
        assert_eq!(
            serde_json::from_str::<Value>(&form["template"]).unwrap(),
            json!({"id":id,"params":params})
        );
    }
    assert!(
        requests[9]
            .path
            .ends_with("/AC00000000000000000000000000000000/Messages.json")
    );
    let sms: BTreeMap<String, String> = serde_urlencoded::from_bytes(&requests[9].body).unwrap();
    assert_eq!(sms["Body"], "Hello SMS");
    assert_eq!(sms["To"], "+15555550101");
    assert!(
        requests[9].headers["authorization"]
            .to_str()
            .unwrap()
            .starts_with("Basic ")
    );
    // Provider IDs are stored, and no fixture claims destination delivery.
    let db = common::client(&h.database).await;
    assert_eq!(
        db.query_one(
            "SELECT COUNT(*) FROM messages WHERE provider_id IS NOT NULL",
            &[]
        )
        .await
        .unwrap()
        .get::<_, i64>(0),
        20
    );
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn policies_reject_missing_opt_in_unapproved_templates_wrong_parameters_and_other_tenants() {
    let h = Harness::new().await;
    let client = h.client();
    let mut config = configuration();
    config["permissions"] = json!([]);
    h.update(config);
    for index in [3, 6, 7, 8] {
        let result = client
            .messages()
            .send(
                serde_json::from_value(cases()[index].clone()).unwrap(),
                &format!("no-consent-{index}"),
            )
            .await;
        assert!(matches!(result,Err(Error::Api {status,..}) if status==403));
    }
    let mut config = configuration();
    config["senders"][1]["provider"]["templates"]["sale"]["approved"] = json!(false);
    h.update(config);
    assert!(
        matches!(client.messages().send(serde_json::from_value(cases()[8].clone()).unwrap(),"unapproved").await,Err(Error::Api {status,..}) if status==403)
    );
    h.update(configuration());
    let mut bad = cases()[6].clone();
    bad["parameters"] = json!({"wrong":"x"});
    assert!(
        matches!(client.messages().send(serde_json::from_value(bad).unwrap(),"bad-params").await,Err(Error::Api {status,..}) if status==403)
    );
    let beta = Client::new(&h.api.url, "beta-key").unwrap();
    assert!(
        matches!(beta.messages().send(serde_json::from_value(cases()[9].clone()).unwrap(),"wrong-tenant").await,Err(Error::Api {status,..}) if status==403)
    );
    assert!(h.state.requests.lock().unwrap().is_empty());
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn queued_promotions_and_whatsapp_recheck_suppressions_before_dispatch() {
    for index in [3, 6, 8] {
        let h = Harness::new().await;
        let client = h.client();
        let request = serde_json::from_value(cases()[index].clone()).unwrap();
        let receipt = client
            .messages()
            .send(request, "before-unsubscribe")
            .await
            .unwrap();
        let mut config = configuration();
        config["permissions"][if index == 3 { 0 } else { 1 }]["suppressed"] = json!(true);
        h.update(config);
        assert!(h.dispatcher.dispatch_one().await.unwrap());
        assert_eq!(
            client
                .messages()
                .get(&receipt.message_id)
                .await
                .unwrap()
                .status,
            DeliveryStatus::Suppressed
        );
        assert!(h.state.requests.lock().unwrap().is_empty());
    }
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn all_providers_handle_rejection_ambiguity_and_replay_without_duplicate_dispatch() {
    for index in [0, 6, 9] {
        for (code, body, expected) in [
            (400, json!({"error":"bad request"}), DeliveryStatus::Failed),
            (429, json!({}), DeliveryStatus::Failed),
            (500, json!({}), DeliveryStatus::DeliveryUnknown),
            (202, json!({}), DeliveryStatus::DeliveryUnknown),
        ] {
            let h = Harness::new().await;
            *h.state.override_reply.lock().unwrap() = Some((code, body));
            let client = h.client();
            let request: SendRequest = serde_json::from_value(cases()[index].clone()).unwrap();
            let receipt = client
                .messages()
                .send(request.clone(), "failure")
                .await
                .unwrap();
            h.dispatcher.dispatch_one().await.unwrap();
            assert_eq!(
                client
                    .messages()
                    .get(&receipt.message_id)
                    .await
                    .unwrap()
                    .status,
                expected
            );
            assert_eq!(
                client.messages().send(request, "failure").await.unwrap(),
                receipt
            );
            assert!(!h.dispatcher.dispatch_one().await.unwrap());
            assert_eq!(h.state.requests.lock().unwrap().len(), 1);
        }
    }
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn durable_restart_preserves_queue_receipts_and_does_not_resend_interrupted_attempts() {
    let h = Harness::new().await;
    let client = h.client();
    let request: SendRequest = serde_json::from_value(cases()[9].clone()).unwrap();
    let receipt = client
        .messages()
        .send(request.clone(), "restart")
        .await
        .unwrap();
    // A different connection sees committed acceptance and can dispatch the pending job.
    let reopened = Arc::new(PostgresStore::connect(&h.database).await.unwrap());
    let app = Application::new(reopened.clone(), h.providers.clone());
    assert_eq!(
        app.send_message(&TenantId::new("alpha").unwrap(), "restart", request.clone())
            .await
            .unwrap(),
        receipt
    );
    let job = reopened.claim().await.unwrap().unwrap();
    assert_eq!(job.attempt.message_key.message_id(), receipt.message_id);
    drop(reopened);
    let recovered = PostgresStore::connect(&h.database).await.unwrap();
    assert!(recovered.claim().await.unwrap().is_none());
    let stored = recovered
        .get(&job.attempt.message_key)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(stored.status(), DeliveryStatus::DeliveryUnknown);
    let mut changed = request;
    if let SendRequest::Sms { body, .. } = &mut changed {
        *body = "different".into()
    }
    assert!(
        app.send_message(&TenantId::new("alpha").unwrap(), "restart", changed)
            .await
            .is_err()
    );
    assert!(h.store.claim().await.unwrap().is_none());
    assert!(h.state.requests.lock().unwrap().is_empty());
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn concurrent_dispatch_connections_claim_each_job_once() {
    let h = Harness::new().await;
    h.client()
        .messages()
        .send(
            serde_json::from_value(cases()[9].clone()).unwrap(),
            "concurrent",
        )
        .await
        .unwrap();
    let other = Arc::new(PostgresStore::connect(&h.database).await.unwrap());
    let second = Dispatcher::new(other, h.providers.clone(), h.providers.clone());
    let (a, b) = tokio::join!(h.dispatcher.dispatch_one(), second.dispatch_one());
    assert_ne!(a.unwrap(), b.unwrap());
    assert_eq!(h.state.requests.lock().unwrap().len(), 1);
}
#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn sdk_reports_auth_not_found_conflict_and_invalid_input_errors() {
    let h = Harness::new().await;
    let client = h.client();
    let request: SendRequest = serde_json::from_value(cases()[9].clone()).unwrap();
    client
        .messages()
        .send(request.clone(), "conflict")
        .await
        .unwrap();
    let mut changed = request.clone();
    if let SendRequest::Sms { body, .. } = &mut changed {
        *body = "different".into()
    }
    assert!(
        matches!(client.messages().send(changed,"conflict").await,Err(Error::Api {status,..}) if status==409)
    );
    assert!(
        matches!(client.messages().get("msg_missing").await,Err(Error::Api {status,..}) if status==404)
    );
    assert!(
        matches!(Client::new(&h.api.url,"wrong").unwrap().messages().send(request.clone(),"key").await,Err(Error::Api {status,..}) if status==401)
    );
    assert!(matches!(
        client.messages().send(request, "bad key").await,
        Err(Error::InvalidRequest(_))
    ));
    assert!(client.messages().get("../escape").await.is_err());
    for invalid in [
        "ftp://example.test",
        "https://user:pass@example.test",
        "https://example.test?secret=x",
    ] {
        assert!(Client::new(invalid, "key").is_err());
    }
    let beta = Client::new(&h.api.url, "beta-key").unwrap();
    let receipt = client
        .messages()
        .send(
            serde_json::from_value(cases()[9].clone()).unwrap(),
            "private",
        )
        .await
        .unwrap();
    assert!(
        matches!(beta.messages().get(&receipt.message_id).await,Err(Error::Api {status,..}) if status==404)
    );
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn temporary_policy_read_failure_keeps_unsent_work_queued() {
    let h = Harness::new().await;
    let client = h.client();
    let receipt = client
        .messages()
        .send(
            serde_json::from_value(cases()[9].clone()).unwrap(),
            "policy-unavailable",
        )
        .await
        .unwrap();
    std::fs::write(&h.config_path, "invalid json").unwrap();
    assert!(h.dispatcher.dispatch_one().await.is_err());
    assert_eq!(
        client
            .messages()
            .get(&receipt.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::Queued
    );
    assert!(h.state.requests.lock().unwrap().is_empty());
    h.update(configuration());
    assert!(h.dispatcher.dispatch_one().await.unwrap());
    assert_eq!(
        client
            .messages()
            .get(&receipt.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::Submitted
    );
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn transactional_whatsapp_needs_opt_in_and_marketing_needs_separate_promotion_permission() {
    let h = Harness::new().await;
    let mut config = configuration();
    config["permissions"][1]["promotional"] = json!(false);
    h.update(config);
    let client = h.client();
    for index in [6, 7] {
        client
            .messages()
            .send(
                serde_json::from_value(cases()[index].clone()).unwrap(),
                &format!("utility-{index}"),
            )
            .await
            .unwrap();
        assert!(h.dispatcher.dispatch_one().await.unwrap());
    }
    assert!(
        matches!(client.messages().send(serde_json::from_value(cases()[8].clone()).unwrap(),"no-marketing").await,Err(Error::Api {status,..}) if status==403)
    );
    assert_eq!(h.state.requests.lock().unwrap().len(), 2);
}

#[test]
fn malformed_and_incompatible_provider_configuration_fails_closed() {
    use relay360_adapters::outgoing::providers::Configuration;
    let check = |value: Value| {
        serde_json::from_value::<Configuration>(value)
            .ok()
            .and_then(|c| c.validate().ok())
            .is_some()
    };
    assert!(check(configuration()));
    assert!(check(
        serde_json::from_str(include_str!("../../../docs/delivery-config.example.json")).unwrap()
    ));
    let mut invalid = configuration();
    let duplicate = invalid["senders"][0].clone();
    invalid["senders"].as_array_mut().unwrap().push(duplicate);
    assert!(!check(invalid));
    for (index, field, value) in [
        (0, "from", json!("invalid")),
        (0, "unsubscribe_group_id", json!(0)),
        (1, "source", json!("555")),
        (2, "account_sid", json!("../../evil")),
    ] {
        let mut invalid = configuration();
        invalid["senders"][index]["provider"][field] = value;
        assert!(!check(invalid));
    }
    let mut invalid = configuration();
    invalid["senders"][1]["provider"]["templates"]["otp"]["parameters"] = json!(["code", "other"]);
    assert!(!check(invalid));
    let mut invalid = configuration();
    invalid["senders"][1]["provider"]["templates"]["sale"]["category"] = json!("transactional");
    assert!(!check(invalid));
    let mut invalid = configuration();
    invalid["senders"][0]["provider"]["templates"]["welcome"]["parameters"] = json!(["subject"]);
    assert!(!check(invalid));
    let mut invalid = configuration();
    invalid["senders"][0]["provider"]["templates"]["welcome"]["id"] = json!("legacy");
    assert!(!check(invalid));
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn promotional_email_requires_unsubscribe_mapping_and_suppression_wins_over_consent() {
    let h = Harness::new().await;
    let client = h.client();
    let mut config = configuration();
    config["senders"][0]["provider"]["templates"]["welcome"]["has_relay360_unsubscribe_link"] =
        json!(false);
    h.update(config);
    assert!(matches!(
        client
            .messages()
            .send(
                serde_json::from_value(cases()[2].clone()).unwrap(),
                "no-relay-link"
            )
            .await,
        Err(Error::Api {
            status: StatusCode::FORBIDDEN,
            ..
        })
    ));
    for index in [3, 5] {
        let mut config = configuration();
        config["senders"][0]["provider"]["unsubscribe_group_id"] = Value::Null;
        h.update(config);
        assert!(
            matches!(client.messages().send(serde_json::from_value(cases()[index].clone()).unwrap(),&format!("no-asm-{index}")).await,Err(Error::Api {status,..}) if status==403)
        );
    }
    let mut config = configuration();
    config["senders"][0]["provider"]["templates"]["welcome"]["has_unsubscribe_link"] = json!(false);
    h.update(config);
    assert!(
        matches!(client.messages().send(serde_json::from_value(cases()[5].clone()).unwrap(),"no-template-link").await,Err(Error::Api {status,..}) if status==403)
    );
    let mut config = configuration();
    let mut suppression = config["permissions"][0].clone();
    suppression["suppressed"] = json!(true);
    config["permissions"]
        .as_array_mut()
        .unwrap()
        .push(suppression);
    h.update(config);
    assert!(
        matches!(client.messages().send(serde_json::from_value(cases()[3].clone()).unwrap(),"suppression-wins").await,Err(Error::Api {status,..}) if status==403)
    );
    assert!(h.state.requests.lock().unwrap().is_empty());
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn provider_transport_failure_is_unknown_and_never_automatically_retried() {
    let h = Harness::new().await;
    let receipt = h
        .client()
        .messages()
        .send(
            serde_json::from_value(cases()[9].clone()).unwrap(),
            "disconnected",
        )
        .await
        .unwrap();
    h._provider.task.abort();
    // Ensure the listening socket is closed, not merely scheduled for cancellation.
    while !h._provider.task.is_finished() {
        tokio::task::yield_now().await;
    }
    assert!(h.dispatcher.dispatch_one().await.unwrap());
    assert_eq!(
        h.client()
            .messages()
            .get(&receipt.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::DeliveryUnknown
    );
    assert!(!h.dispatcher.dispatch_one().await.unwrap());
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn postgres_concurrent_acceptance_returns_one_receipt_and_one_dispatch() {
    use relay360_core::{
        message::{IdempotencyKey, MessageKey, ValidatedSubmission},
        ports::Acceptance,
    };
    let h = Harness::new().await;
    let other = PostgresStore::connect(&h.database).await.unwrap();
    let a = MessageKey::new("alpha", "msg_concurrent_a").unwrap();
    let b = MessageKey::new("alpha", "msg_concurrent_b").unwrap();
    let idem = IdempotencyKey::new("shared-key").unwrap();
    let submission = ValidatedSubmission::try_from(
        serde_json::from_value::<SendRequest>(cases()[9].clone()).unwrap(),
    )
    .unwrap();
    let (first, second) = tokio::join!(
        h.store.accept(&a, &idem, &submission),
        other.accept(&b, &idem, &submission)
    );
    let receipt = |result| match result {
        Acceptance::Created(r) | Acceptance::Replayed(r) => r,
        _ => panic!("same request must replay"),
    };
    assert_eq!(receipt(first.unwrap()), receipt(second.unwrap()));
    assert!(h.dispatcher.dispatch_one().await.unwrap());
    assert!(!h.dispatcher.dispatch_one().await.unwrap());
    assert_eq!(h.state.requests.lock().unwrap().len(), 1);
}

/// SMTP dialogue fixture exercises protocol outcomes; Compose separately proves Postfix delivery.
async fn smtp_fixture(reply: Option<&'static str>) -> (u16, Arc<Mutex<String>>, Server) {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let captured = Arc::new(Mutex::new(String::new()));
    let copy = captured.clone();
    let task = tokio::spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        let (read, mut write) = stream.into_split();
        let mut lines = BufReader::new(read).lines();
        write.write_all(b"220 fixture ESMTP\r\n").await.unwrap();
        while let Some(line) = lines.next_line().await.unwrap() {
            let response = if line.starts_with("EHLO") {
                "250 fixture\r\n"
            } else if line.starts_with("MAIL FROM:") || line.starts_with("RCPT TO:") {
                "250 OK\r\n"
            } else if line == "DATA" {
                write.write_all(b"354 send content\r\n").await.unwrap();
                while let Some(line) = lines.next_line().await.unwrap() {
                    if line == "." {
                        break;
                    }
                    let mut body = copy.lock().unwrap();
                    body.push_str(&line);
                    body.push('\n');
                }
                let Some(reply) = reply else { return };
                reply
            } else if line == "QUIT" {
                let _ = write.write_all(b"221 bye\r\n").await;
                return;
            } else {
                "250 OK\r\n"
            };
            if write.write_all(response.as_bytes()).await.is_err() {
                return;
            }
        }
    });
    (
        port,
        captured,
        Server {
            url: String::new(),
            task,
        },
    )
}

fn smtp_configuration(port: u16) -> Value {
    json!({"senders":[{"tenant":"alpha","id":"mail","verified":true,"provider":{
        "type":"smtp","host":"127.0.0.1","port":port,"from":"sender@example.test","tls":"none"
    }}]})
}

#[test]
fn smtp_configuration_fails_closed_without_affecting_other_provider_mappings() {
    use relay360_adapters::outgoing::providers::{Configuration, ConfiguredProviders};
    let valid = |value| {
        serde_json::from_value::<Configuration>(value)
            .ok()
            .and_then(|c| c.validate().ok())
            .is_some()
    };
    assert!(valid(smtp_configuration(25)));
    assert!(valid(
        serde_json::from_str(include_str!("../../../config/local-smtp.json")).unwrap()
    ));
    for (field, value) in [
        ("port", json!(0)),
        ("host", json!("smtp://host")),
        ("from", json!("Bad\r\nBcc: victim@example.test")),
        ("username_env", json!("USER")),
        ("tls", json!("opportunistic")),
    ] {
        let mut c = smtp_configuration(25);
        c["senders"][0]["provider"][field] = value;
        assert!(!valid(c), "{field}");
    }
    let mut c = smtp_configuration(25);
    c["senders"][0]["provider"]["username_env"] = json!("USER");
    c["senders"][0]["provider"]["password_env"] = json!("PASSWORD");
    assert!(!valid(c.clone()), "no plaintext authentication");
    c["senders"][0]["provider"]
        .as_object_mut()
        .unwrap()
        .remove("tls");
    assert!(valid(c.clone()), "default required STARTTLS");
    let dir = TempDir::new().unwrap();
    let path = dir.path().join("smtp.json");
    std::fs::write(&path, c.to_string()).unwrap();
    struct Missing;
    impl Credentials for Missing {
        fn resolve(&self, _: &str) -> Option<String> {
            None
        }
    }
    assert!(
        ConfiguredProviders::with_credentials(&path, Endpoints::default(), Arc::new(Missing))
            .is_err()
    );
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn smtp_http_dispatch_maps_outcomes_and_replay_never_resends() {
    for (reply, expected) in [
        (
            Some("250 2.0.0 queued as fixture\r\n"),
            DeliveryStatus::Submitted,
        ),
        (Some("550 5.7.1 rejected\r\n"), DeliveryStatus::Failed),
        (
            Some("451 4.3.0 temporary\r\n"),
            DeliveryStatus::DeliveryUnknown,
        ),
        (None, DeliveryStatus::DeliveryUnknown),
    ] {
        for content in [
            json!({"type":"text","body":"SMTP fixture\n.leading dot"}),
            json!({"type":"html","body":"<b>SMTP fixture</b>"}),
        ] {
            let h = Harness::new().await;
            let (port, captured, _smtp) = smtp_fixture(reply).await;
            h.update(smtp_configuration(port));
            let request: SendRequest = serde_json::from_value(json!({"channel":"email","sender_id":"mail","to":"buyer@example.test","purpose":"transactional","subject":"SMTP test","content":content})).unwrap();
            let receipt = h
                .client()
                .messages()
                .send(request.clone(), "smtp-once")
                .await
                .unwrap();
            assert!(h.dispatcher.dispatch_one().await.unwrap());
            assert_eq!(
                h.client()
                    .messages()
                    .get(&receipt.message_id)
                    .await
                    .unwrap()
                    .status,
                expected
            );
            assert_eq!(
                h.client()
                    .messages()
                    .send(request, "smtp-once")
                    .await
                    .unwrap(),
                receipt
            );
            assert!(!h.dispatcher.dispatch_one().await.unwrap());
            let body = captured.lock().unwrap();
            assert!(body.contains("SMTP fixture"));
            assert!(body.contains("Unsubscribe"), "{body}");
            assert!(body.contains("Message-ID: <attempt_"));
            assert!(body.contains("To: buyer@example.test"));
            if content["type"] == "text" {
                assert!(body.contains("..leading dot"));
            }
        }
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn smtp_rejects_promotions_templates_unverified_and_cross_tenant_before_queueing() {
    let h = Harness::new().await;
    h.update(smtp_configuration(1)); // No listening server: policy must reject without I/O.
    for index in [2, 3, 5] {
        assert!(
            matches!(h.client().messages().send(serde_json::from_value(cases()[index].clone()).unwrap(), &format!("unsupported-{index}")).await, Err(Error::Api {status,..}) if status == 403)
        );
    }
    let beta = Client::new(&h.api.url, "beta-key").unwrap();
    assert!(
        matches!(beta.messages().send(serde_json::from_value(cases()[0].clone()).unwrap(), "other-tenant").await, Err(Error::Api {status,..}) if status == 403)
    );
    let mut c = smtp_configuration(1);
    c["senders"][0]["verified"] = json!(false);
    h.update(c);
    assert!(
        matches!(h.client().messages().send(serde_json::from_value(cases()[0].clone()).unwrap(), "unverified").await, Err(Error::Api {status,..}) if status == 403)
    );
    assert!(!h.dispatcher.dispatch_one().await.unwrap());
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL: run scripts/verify_compose.py"]
async fn simulated_smtp_never_opens_a_connection() {
    use relay360_core::{
        delivery::{DeliveryAttempt, SubmissionOutcome},
        message::{MessageKey, ValidatedSubmission},
        ports::ChannelGateway,
    };
    let h = Harness::new().await;
    let (port, _, smtp) = smtp_fixture(None).await;
    let c = smtp_configuration(port);
    h.store
        .replace_setting("delivery_policy", &c.to_string())
        .await
        .unwrap();
    let gateway = ConfiguredProviders::from_database(h.store.clone(), &h.config_path, true)
        .await
        .unwrap();
    let attempt = DeliveryAttempt {
        attempt_id: "attempt_simulated".into(),
        message_key: MessageKey::new("alpha", "msg_simulated").unwrap(),
        integration_id: "mail".into(),
    };
    let request = ValidatedSubmission::try_from(
        serde_json::from_value::<SendRequest>(cases()[0].clone()).unwrap(),
    )
    .unwrap();
    assert!(
        matches!(gateway.submit(&attempt, &request).await, SubmissionOutcome::Accepted {provider_message_id} if provider_message_id.starts_with("simulated_"))
    );
    assert!(!smtp.task.is_finished());
}

#[test]
fn disabled_phone_mappings_need_no_credentials_but_explicit_opt_in_does() {
    use relay360_core::message::Channel;
    assert!(ChannelAvailability::default().enabled(Channel::Email));
    assert!(!ChannelAvailability::default().enabled(Channel::Sms));
    assert!(!ChannelAvailability::default().enabled(Channel::Whatsapp));
    assert!(
        !ChannelAvailability {
            sms: true,
            whatsapp: false
        }
        .enabled(Channel::Whatsapp)
    );
    assert!(
        !ChannelAvailability {
            sms: false,
            whatsapp: true
        }
        .enabled(Channel::Sms)
    );
    struct Missing;
    impl Credentials for Missing {
        fn resolve(&self, _: &str) -> Option<String> {
            None
        }
    }
    let dir = TempDir::new().unwrap();
    let path = dir.path().join("phone-gates.json");
    let mut config = configuration();
    config["senders"][0]["provider"] = smtp_configuration(1)["senders"][0]["provider"].clone();
    std::fs::write(&path, config.to_string()).unwrap();
    assert!(
        ConfiguredProviders::with_credentials(&path, Endpoints::default(), Arc::new(Missing))
            .is_ok()
    );
    for channels in [
        ChannelAvailability {
            sms: true,
            whatsapp: false,
        },
        ChannelAvailability {
            sms: false,
            whatsapp: true,
        },
    ] {
        assert!(
            ConfiguredProviders::with_credentials_and_channels(
                &path,
                Endpoints::default(),
                Arc::new(Missing),
                channels
            )
            .is_err()
        );
    }
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn disabled_phone_gates_block_api_runtime_and_direct_gateway_without_provider_io() {
    use relay360_core::{
        delivery::SubmissionOutcome, message::ValidatedSubmission, ports::ChannelGateway,
    };
    let h = Harness::new().await;
    let disabled = Arc::new(
        ConfiguredProviders::with_credentials(
            &h.config_path,
            Endpoints::default(),
            Arc::new(Secrets),
        )
        .unwrap(),
    );
    let app = Application::new(h.store.clone(), disabled.clone());
    let tenant = TenantId::new("alpha").unwrap();
    for index in [6, 9] {
        let request: SendRequest = serde_json::from_value(cases()[index].clone()).unwrap();
        assert!(
            app.send_message(&tenant, "disabled", request.clone())
                .await
                .is_err()
        );
        // Accept under explicit opt-in, then turn off before runtime dispatch.
        let receipt = h
            .client()
            .messages()
            .send(request.clone(), &format!("pending-{index}"))
            .await
            .unwrap();
        let job = h.store.claim().await.unwrap().unwrap();
        assert_eq!(
            disabled
                .submit(
                    &job.attempt,
                    &ValidatedSubmission::try_from(request).unwrap()
                )
                .await,
            SubmissionOutcome::RejectedPermanent
        );
        h.store
            .finish(&job, DeliveryStatus::Queued, None)
            .await
            .unwrap();
        let dispatcher = Dispatcher::new(h.store.clone(), disabled.clone(), disabled.clone());
        assert!(dispatcher.dispatch_one().await.unwrap());
        assert_eq!(
            h.client()
                .messages()
                .get(&receipt.message_id)
                .await
                .unwrap()
                .status,
            DeliveryStatus::Suppressed
        );
        assert!(!h.dispatcher.dispatch_one().await.unwrap()); // Re-enable never releases suppressed work.
    }
    assert!(h.state.requests.lock().unwrap().is_empty());
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn migration_holds_historical_phone_jobs_without_blocking_email_or_losing_history() {
    use relay360_core::message::{IdempotencyKey, MessageKey, ValidatedSubmission};
    let database = common::database_url().await;
    let client = common::client(&database).await;
    client
        .batch_execute(include_str!(
            "../../../packages/adapters/src/outgoing/repositories/migrations/0001_messaging.sql"
        ))
        .await
        .unwrap();
    let legacy = cases()[9].to_string();
    client.execute("INSERT INTO messages(tenant,id,idem,payload) VALUES('alpha','msg_legacy_phone','legacy',$1)",&[&legacy]).await.unwrap();
    let store = PostgresStore::connect(&database).await.unwrap();
    assert!(store.claim().await.unwrap().is_none());
    let key = MessageKey::new("alpha", "msg_legacy_phone").unwrap();
    assert_eq!(
        store.get(&key).await.unwrap().unwrap().status(),
        DeliveryStatus::Queued
    );
    // Original receipt remains a replay, without making the old job eligible.
    let request = ValidatedSubmission::try_from(
        serde_json::from_value::<SendRequest>(cases()[9].clone()).unwrap(),
    )
    .unwrap();
    assert!(matches!(
        store
            .check_idempotency(
                &TenantId::new("alpha").unwrap(),
                &IdempotencyKey::new("legacy").unwrap(),
                &request
            )
            .await
            .unwrap(),
        relay360_core::ports::IdempotencyCheck::Replayed(_)
    ));
    let email = ValidatedSubmission::try_from(
        serde_json::from_value::<SendRequest>(cases()[0].clone()).unwrap(),
    )
    .unwrap();
    store
        .accept(
            &MessageKey::new("alpha", "msg_new_email").unwrap(),
            &IdempotencyKey::new("email").unwrap(),
            &email,
        )
        .await
        .unwrap();
    let job = store.claim().await.unwrap().unwrap();
    assert_eq!(job.attempt.message_key.message_id(), "msg_new_email");
    let row = client
        .query_one(
            "SELECT phone_opt_in,claimed,status FROM messages WHERE id='msg_legacy_phone'",
            &[],
        )
        .await
        .unwrap();
    assert!(!row.get::<_, bool>(0));
    assert!(!row.get::<_, bool>(1));
    assert_eq!(row.get::<_, String>(2), "\"queued\"");
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn saved_template_survives_restart_and_smtp_dispatches_original_snapshot() {
    use relay360_core::{
        ports::TemplateStore,
        templates::{EmailTemplate, TemplateFormat},
    };
    let h = Harness::new().await;
    let (port, captured, _smtp) = smtp_fixture(Some("250 queued as fixture\r\n")).await;
    h.update(smtp_configuration(port));
    let tenant = TenantId::new("alpha").unwrap();
    let mut template = EmailTemplate {
        name: "confirm".into(),
        subject: "Hello {{name}}".into(),
        format: TemplateFormat::Html,
        body: "<p>Original {{name}}</p><a href=\"{{url:link}}\">Confirm</a>".into(),
    };
    h.store.save_template(&tenant, &template).await.unwrap();
    let request: SendRequest = serde_json::from_value(json!({"channel":"email","sender_id":"mail","to":"buyer@example.test","purpose":"transactional","content":{"type":"saved_template","name":"confirm","values":{"name":"Alex","link":"https://example.test/confirm"}}})).unwrap();
    let receipt = h
        .client()
        .messages()
        .send(request.clone(), "saved-once")
        .await
        .unwrap();
    template.subject = "Edited subject".into();
    template.body = "Changed body".into();
    h.store.save_template(&tenant, &template).await.unwrap();
    let reopened = Arc::new(PostgresStore::connect(&h.database).await.unwrap());
    assert_eq!(
        reopened.get_template(&tenant, "confirm").await.unwrap(),
        Some(template)
    );
    assert!(
        reopened
            .get_template(&TenantId::new("beta").unwrap(), "confirm")
            .await
            .unwrap()
            .is_none()
    );
    let app =
        Application::new(reopened.clone(), h.providers.clone()).with_templates(reopened.clone());
    assert_eq!(
        app.send_message(&tenant, "saved-once", request.clone())
            .await
            .unwrap(),
        receipt
    );
    let concurrent = tokio::join!(
        app.send_message(&tenant, "saved-once", request.clone()),
        app.send_message(&tenant, "saved-once", request.clone())
    );
    assert_eq!(concurrent.0.unwrap(), receipt);
    assert_eq!(concurrent.1.unwrap(), receipt);
    let dispatcher = Dispatcher::new(reopened.clone(), h.providers.clone(), h.providers.clone());
    assert!(dispatcher.dispatch_one().await.unwrap());
    assert!(!dispatcher.dispatch_one().await.unwrap());
    let smtp = captured.lock().unwrap().clone();
    assert!(smtp.contains("Subject: Hello Alex"), "{smtp}");
    assert!(smtp.contains("Original Alex"), "{smtp}");
    assert!(!smtp.contains("Changed body"));
    assert_eq!(
        h.client()
            .messages()
            .get(&receipt.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::Submitted
    );
    let mut changed = serde_json::to_value(request).unwrap();
    changed["content"]["values"]["name"] = json!("Other");
    assert!(matches!(
        app.send_message(
            &tenant,
            "saved-once",
            serde_json::from_value(changed).unwrap()
        )
        .await,
        Err(relay360_application::ApplicationError::IdempotencyConflict)
    ));
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL"]
async fn unsubscribe_blocks_pending_and_future_mail_across_purposes() {
    let h = Harness::new().await;
    let client = h.client();
    let request: SendRequest = serde_json::from_value(cases()[0].clone()).unwrap();
    let receipt = client
        .messages()
        .send(request.clone(), "first")
        .await
        .unwrap();
    assert!(h.dispatcher.dispatch_one().await.unwrap());
    let mail: Value = serde_json::from_slice(&h.state.requests.lock().unwrap()[0].body).unwrap();
    let url = mail["content"][0]["value"]
        .as_str()
        .unwrap()
        .split_whitespace()
        .last()
        .unwrap();
    let path = url
        .strip_prefix("https://mail.example.test/v1/unsubscribe/")
        .unwrap();
    assert_eq!(path.len(), 48);
    let endpoint = format!("{}/v1/unsubscribe/{path}", h.api.url);
    let http = reqwest::Client::new();
    assert!(
        http.get(&endpoint)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap()
            .contains("method=\"post\"")
    );
    assert_eq!(
        http.post(format!("{}/v1/unsubscribe/{}", h.api.url, "0".repeat(48)))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    let pending = client
        .messages()
        .send(request.clone(), "pending")
        .await
        .unwrap();
    for _ in 0..2 {
        assert_eq!(http.post(&endpoint).send().await.unwrap().status(), 200);
    }
    assert!(h.dispatcher.dispatch_one().await.unwrap());
    assert_eq!(
        client
            .messages()
            .get(&pending.message_id)
            .await
            .unwrap()
            .status,
        DeliveryStatus::Suppressed
    );
    assert_eq!(
        client.messages().send(request, "first").await.unwrap(),
        receipt
    );
    for mut value in cases().into_iter().take(6) {
        if value["purpose"] == "transactional" {
            value["to"] = json!("BUYER@example.test");
        }
        assert_eq!(
            http.post(format!("{}/v1/messages", h.api.url))
                .bearer_auth("alpha-key")
                .header("idempotency-key", "new")
                .json(&value)
                .send()
                .await
                .unwrap()
                .status(),
            403
        );
    }
    assert_eq!(h.state.requests.lock().unwrap().len(), 1);
    let mut other = cases()[0].clone();
    other["to"] = json!("other@example.test");
    client
        .messages()
        .send(serde_json::from_value(other).unwrap(), "other")
        .await
        .unwrap();
    let db = PostgresStore::connect(&h.database).await.unwrap();
    let providers = ConfiguredProviders::with_credentials_and_channels(
        &h.config_path,
        Endpoints::default(),
        Arc::new(Secrets),
        ChannelAvailability::default(),
    )
    .unwrap()
    .with_workspace_store(Arc::new(db));
    use relay360_core::ports::SendPolicyStore;
    for tenant in ["alpha", "beta"] {
        assert_eq!(
            providers
                .email_unsubscribed(&TenantId::new(tenant).unwrap(), "buyer@example.test")
                .await
                .unwrap(),
            tenant == "alpha"
        );
    }
}
