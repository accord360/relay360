mod common;
use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use relay360_adapters::{
    ApiKeys, local_application,
    outgoing::repositories::{
        PostgresStore,
        workspaces::{CustomerIdentity, WorkspaceError},
    },
};
use relay360_core::workspaces::{WorkspaceAction, WorkspaceRole};
use serde_json::{Value, json};
use std::sync::Arc;
use tower::ServiceExt;
const ISSUER: &str = "https://login.example.test/directories/relay";
const GATEWAY: &str = "fixture-only-gateway-secret-that-is-long-enough-for-64-character-rule";
fn identity(subject: &str, email: &str) -> CustomerIdentity {
    CustomerIdentity {
        issuer: ISSUER.into(),
        subject: subject.into(),
        email: email.into(),
    }
}
async fn call(
    router: axum::Router,
    who: &CustomerIdentity,
    path: &str,
    payload: Option<Value>,
) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(if payload.is_some() { "POST" } else { "GET" })
        .uri(path)
        .header("authorization", format!("Bearer {GATEWAY}"))
        .header("x-relay-issuer", &who.issuer)
        .header("x-relay-subject", &who.subject)
        .header("x-relay-email", &who.email)
        .header("content-type", "application/json")
        .body(Body::from(
            payload.map(|v| v.to_string()).unwrap_or_default(),
        ))
        .unwrap();
    let response = router.oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}
#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn workspace_authority_is_durable_and_never_uses_email_as_identity() {
    let db = common::database_url().await;
    let store = Arc::new(PostgresStore::connect(&db).await.unwrap());
    let alice = identity("alice", "alice@example.test");
    let bob = identity("bob", "bob@example.test");
    let a = store
        .create_workspace(&alice, "Alice workspace")
        .await
        .unwrap();
    let b = store.create_workspace(&bob, "Bob workspace").await.unwrap();
    let aid = a["id"].as_str().unwrap();
    let bid = b["id"].as_str().unwrap();
    let keys = ApiKeys::default()
        .with_dashboard(store.clone(), GATEWAY, ISSUER)
        .unwrap();
    let router = relay360_api::router(local_application(), keys);
    assert_eq!(
        call(
            router.clone(),
            &alice,
            "/dashboard/workspaces",
            Some(json!({"name":"Invalid","tenant":"forged"}))
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    let forged = Request::builder()
        .uri("/dashboard/me")
        .header("authorization", "Bearer forged-browser-token")
        .header("x-relay-issuer", ISSUER)
        .header("x-relay-subject", "alice")
        .header("x-relay-email", &alice.email)
        .body(Body::empty())
        .unwrap();
    assert_eq!(
        router.clone().oneshot(forged).await.unwrap().status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        call(
            router.clone(),
            &bob,
            &format!("/dashboard/workspaces/{aid}"),
            None
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let mut impostor = alice.clone();
    impostor.subject = "different-subject".into();
    assert!(matches!(
        store.workspace_role(&impostor, aid).await,
        Err(WorkspaceError::Forbidden)
    ));
    impostor = alice.clone();
    impostor.issuer = "https://other-issuer.test".into();
    assert!(store.workspace_role(&impostor, aid).await.is_err());
    let invite = store
        .workspace_action(
            &alice,
            aid,
            WorkspaceAction::Invite {
                email: bob.email.clone(),
                role: WorkspaceRole::Viewer,
            },
        )
        .await
        .unwrap();
    let token = invite["invitation"].as_str().unwrap();
    assert!(store.accept_invitation(&alice, token).await.is_err());
    store.accept_invitation(&bob, token).await.unwrap();
    assert!(store.accept_invitation(&bob, token).await.is_err());
    assert_eq!(
        store.customer_me(&bob).await.unwrap()["workspaces"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(
        call(
            router.clone(),
            &bob,
            &format!("/dashboard/workspaces/{aid}"),
            Some(json!({"action":"create_key","name":"unauthorized"}))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let request = Request::builder()
        .method("POST")
        .uri("/v1/email-templates")
        .header("authorization", format!("Bearer {GATEWAY}"))
        .header("x-relay-issuer", ISSUER)
        .header("x-relay-subject", "bob")
        .header("x-relay-email", &bob.email)
        .header("x-relay-workspace", aid)
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"name":"secret","subject":"Secret","format":"text","body":"secret"}).to_string(),
        ))
        .unwrap();
    assert_eq!(
        router.clone().oneshot(request).await.unwrap().status(),
        StatusCode::UNAUTHORIZED
    );
    let key = store
        .workspace_action(
            &alice,
            aid,
            WorkspaceAction::CreateKey {
                name: "test".into(),
            },
        )
        .await
        .unwrap();
    let secret = key["key"].as_str().unwrap();
    assert_eq!(
        store.workspace_key_tenant(secret).await.unwrap().as_deref(),
        Some(aid)
    );
    assert_eq!(store.workspace_key_tenant("invalid").await.unwrap(), None);
    store
        .workspace_action(
            &alice,
            aid,
            WorkspaceAction::RevokeKey {
                key_id: key["id"].as_str().unwrap().into(),
            },
        )
        .await
        .unwrap();
    assert!(store.workspace_key_tenant(secret).await.unwrap().is_none());
    let bob_id = store.customer_me(&bob).await.unwrap()["user_id"]
        .as_str()
        .unwrap()
        .to_owned();
    store
        .workspace_action(
            &alice,
            aid,
            WorkspaceAction::RemoveMember { user_id: bob_id },
        )
        .await
        .unwrap();
    assert!(store.workspace_role(&bob, aid).await.is_err());
    assert_eq!(
        store.workspace_role(&bob, bid).await.unwrap(),
        WorkspaceRole::Owner
    );
    let restarted = PostgresStore::connect(&db).await.unwrap();
    assert_eq!(
        restarted.workspace_role(&alice, aid).await.unwrap(),
        WorkspaceRole::Owner
    );
    let user_id = store.customer_me(&alice).await.unwrap()["user_id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        store
            .workspace_action(&alice, aid, WorkspaceAction::RemoveMember { user_id })
            .await
            .is_err()
    );
}
#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn sending_identity_requires_current_tenant_bound_dns_evidence() {
    let db = common::database_url().await;
    let store = PostgresStore::connect(&db).await.unwrap();
    let alice = identity("alice", "alice@example.test");
    let bob = identity("bob", "bob@example.test");
    let workspace = store.create_workspace(&alice, "Brand").await.unwrap();
    let id = workspace["id"].as_str().unwrap();
    let brand=serde_json::from_value(json!({"logo_url":"https://example.test/logo.png","primary_color":"#223344","footer":"Team","default_sender":"hello@example.test"})).unwrap();
    store
        .workspace_action(&alice, id, WorkspaceAction::Branding { branding: brand })
        .await
        .unwrap();
    store
        .workspace_action(
            &alice,
            id,
            WorkspaceAction::ConnectDomain {
                domain: "example.test".into(),
            },
        )
        .await
        .unwrap();
    assert!(
        !store
            .workspace_sender_allowed(id, "hello@example.test")
            .await
            .unwrap()
    );
    let challenge = store
        .domain_challenge(&alice, id, "example.test")
        .await
        .unwrap();
    assert!(
        store
            .domain_challenge(&bob, id, "example.test")
            .await
            .is_err()
    );
    store
        .record_domain_verification(&alice, id, "example.test", &challenge, true)
        .await
        .unwrap();
    assert!(
        store
            .workspace_sender_allowed(id, "hello@example.test")
            .await
            .unwrap()
    );
    assert!(
        !store
            .workspace_sender_allowed(id, "other@example.test")
            .await
            .unwrap()
    );
    let client = common::client(&db).await;
    client
        .execute(
            "UPDATE workspace_domains SET verified_until=now()-interval '1 second'",
            &[],
        )
        .await
        .unwrap();
    assert!(
        !store
            .workspace_sender_allowed(id, "hello@example.test")
            .await
            .unwrap()
    );
    assert!(
        store
            .workspace_sender_allowed("local", "operator@example.test")
            .await
            .unwrap()
    );
    assert!(
        !store
            .workspace_sender_allowed("ws_nonexistent", "hello@example.test")
            .await
            .unwrap()
    );
}

#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn live_workspace_acceptance_and_dispatch_both_recheck_domain_proof() {
    use relay360_adapters::outgoing::providers::ConfiguredProviders;
    use relay360_application::Application;
    use relay360_runtime::Dispatcher;
    let db = common::database_url().await;
    let store = Arc::new(PostgresStore::connect(&db).await.unwrap());
    let alice = identity("alice", "alice@example.test");
    let workspace = store.create_workspace(&alice, "Live gate").await.unwrap();
    let id = workspace["id"].as_str().unwrap();
    let tenant = relay360_core::message::TenantId::new(id).unwrap();
    let brand = serde_json::from_value(json!({"logo_url":"","primary_color":"#123456","footer":"","default_sender":"hello@example.test"})).unwrap();
    store
        .workspace_action(&alice, id, WorkspaceAction::Branding { branding: brand })
        .await
        .unwrap();
    store
        .workspace_action(
            &alice,
            id,
            WorkspaceAction::ConnectDomain {
                domain: "example.test".into(),
            },
        )
        .await
        .unwrap();
    let policy = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(policy.path(),json!({"senders":[{"tenant":id,"id":"team-email","verified":true,"provider":{"type":"smtp","host":"127.0.0.1","port":9,"from":"hello@example.test","tls":"none"}}]}).to_string()).unwrap();
    let providers = Arc::new(
        ConfiguredProviders::from_database(store.clone(), policy.path(), false)
            .await
            .unwrap()
            .with_workspace_store(store.clone()),
    );
    let app = Application::new(store.clone(), providers.clone());
    let message:relay360_core::message::SendRequest=serde_json::from_value(json!({"channel":"email","sender_id":"team-email","to":"recipient@example.test","purpose":"transactional","subject":"Fixture","content":{"type":"text","body":"Fixture"}})).unwrap();
    assert!(
        app.send_message(&tenant, "unverified", message.clone())
            .await
            .is_err()
    );
    let challenge = store
        .domain_challenge(&alice, id, "example.test")
        .await
        .unwrap();
    store
        .record_domain_verification(&alice, id, "example.test", &challenge, true)
        .await
        .unwrap();
    let receipt = app
        .send_message(&tenant, "verified", message)
        .await
        .unwrap();
    store
        .record_domain_verification(&alice, id, "example.test", &challenge, false)
        .await
        .unwrap();
    let dispatcher = Dispatcher::new(store, providers.clone(), providers);
    assert!(dispatcher.dispatch_one().await.unwrap());
    let status = app.get_message(&tenant, &receipt.message_id).await.unwrap();
    assert_eq!(
        serde_json::to_value(status).unwrap()["status"],
        "suppressed"
    );
}

#[tokio::test]
async fn public_branded_preview_validates_inputs_without_a_key() {
    let router = relay360_api::router(local_application(), ApiKeys::default());
    let payload = json!({"template":{"name":"draft","subject":"Hello {{name}}","format":"html","body":"<p>Hello {{name}}</p>"},"values":{"name":"Alex"},"branding":{"logo_url":"https://example.test/logo.png","primary_color":"#224466","footer":"Team <script>","default_sender":"hello@example.test"}});
    let request = |payload: Value| {
        Request::builder()
            .method("POST")
            .uri("/v1/email-templates/preview")
            .header("content-type", "application/json")
            .body(Body::from(payload.to_string()))
            .unwrap()
    };
    let response = router
        .clone()
        .oneshot(request(payload.clone()))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let result: Value =
        serde_json::from_slice(&to_bytes(response.into_body(), 1024 * 1024).await.unwrap())
            .unwrap();
    let body = result["content"]["body"].as_str().unwrap();
    assert!(body.contains("#224466"));
    assert!(body.contains("https://example.test/logo.png"));
    assert!(body.contains("Team &lt;script&gt;"));
    assert!(body.contains("Hello Alex"));
    let mut invalid = payload;
    invalid["branding"]["primary_color"] = json!("red;background:url(evil)");
    assert_eq!(
        router.oneshot(request(invalid)).await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn saved_template_branding_is_snapshotted_and_replay_preserves_it() {
    use relay360_adapters::outgoing::providers::ConfiguredProviders;
    use relay360_application::Application;
    use relay360_core::message::{SendRequest, TenantId};
    let db = common::database_url().await;
    let store = Arc::new(PostgresStore::connect(&db).await.unwrap());
    let alice = identity("alice", "alice@example.test");
    let workspace = store.create_workspace(&alice, "Snapshots").await.unwrap();
    let id = workspace["id"].as_str().unwrap();
    let tenant = TenantId::new(id).unwrap();
    let mut brand:relay360_core::workspaces::Branding=serde_json::from_value(json!({"logo_url":"https://example.test/logo.png","primary_color":"#224466","footer":"Original footer","default_sender":"hello@example.test"})).unwrap();
    store
        .workspace_action(
            &alice,
            id,
            WorkspaceAction::Branding {
                branding: brand.clone(),
            },
        )
        .await
        .unwrap();
    let policy = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(policy.path(),json!({"simulation_only":true,"senders":[{"tenant":id,"id":"team-email","verified":true,"provider":{"type":"smtp","host":"127.0.0.1","port":9,"from":"hello@example.test","tls":"none"}}]}).to_string()).unwrap();
    let providers = Arc::new(
        ConfiguredProviders::from_database(store.clone(), policy.path(), true)
            .await
            .unwrap()
            .with_workspace_store(store.clone()),
    );
    let app = Application::new(store.clone(), providers).with_templates(store.clone());
    app.save_template(
        &tenant,
        serde_json::from_value(
            json!({"name":"welcome","subject":"Hello","format":"html","body":"<p>Welcome</p>"}),
        )
        .unwrap(),
    )
    .await
    .unwrap();
    let message:SendRequest=serde_json::from_value(json!({"channel":"email","sender_id":"team-email","to":"recipient@example.test","purpose":"transactional","content":{"type":"saved_template","name":"welcome","values":{}}})).unwrap();
    let first = app
        .send_message(&tenant, "first", message.clone())
        .await
        .unwrap();
    brand.footer = "Changed footer".into();
    store
        .workspace_action(&alice, id, WorkspaceAction::Branding { branding: brand })
        .await
        .unwrap();
    assert_eq!(
        app.send_message(&tenant, "first", message.clone())
            .await
            .unwrap()
            .message_id,
        first.message_id
    );
    let second = app.send_message(&tenant, "second", message).await.unwrap();
    let client = common::client(&db).await;
    let original: String = client
        .query_one(
            "SELECT delivery_payload FROM messages WHERE tenant=$1 AND id=$2",
            &[&id, &first.message_id],
        )
        .await
        .unwrap()
        .get(0);
    assert!(original.contains("Original footer"));
    assert!(!original.contains("Changed footer"));
    assert!(original.contains("logo.png"));
    assert!(original.contains("#224466"));
    let changed: String = client
        .query_one(
            "SELECT delivery_payload FROM messages WHERE tenant=$1 AND id=$2",
            &[&id, &second.message_id],
        )
        .await
        .unwrap()
        .get(0);
    assert!(changed.contains("Changed footer"));
}

#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn personal_workspace_is_unique_per_identity_and_independent_of_names() {
    let db = common::database_url().await;
    let store = PostgresStore::connect(&db).await.unwrap();
    let alice = identity("alice", "same@example.test");
    let bob = identity("bob", "same@example.test");
    let team = store
        .create_workspace(&alice, "Personal Workspace")
        .await
        .unwrap();
    let (first, second) = tokio::join!(store.customer_me(&alice), store.customer_me(&alice));
    let me = first.unwrap();
    assert_eq!(me, second.unwrap());
    let personal = me["personal_workspace"].as_str().unwrap();
    assert_ne!(team["id"], personal);
    assert_eq!(me["workspaces"].as_array().unwrap().len(), 2);
    assert_eq!(
        store.workspace_role(&alice, personal).await.unwrap(),
        WorkspaceRole::Owner
    );
    let other = store.customer_me(&bob).await.unwrap();
    assert_ne!(other["personal_workspace"], personal);
    assert_eq!(other["workspaces"].as_array().unwrap().len(), 1);
    assert_eq!(other["workspaces"][0]["name"], "Personal Workspace");
    assert!(store.workspace_role(&bob, personal).await.is_err());
    let renamed = identity("alice", "new@example.test");
    assert_eq!(
        store.customer_me(&renamed).await.unwrap()["personal_workspace"],
        personal
    );
}
