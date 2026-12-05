use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode, header::WWW_AUTHENTICATE},
};
use relay360_adapters::{ApiKeys, local_application};
use relay360_core::message::TenantId;
use serde_json::{Value, json};
use tower::ServiceExt;

fn app() -> Router {
    let mut keys = ApiKeys::default();
    keys.register(TenantId::new("alpha").unwrap(), "alpha-key")
        .unwrap();
    keys.register(TenantId::new("beta").unwrap(), "beta-key")
        .unwrap();
    relay360_api::router(local_application(), keys)
}

fn sms() -> Value {
    json!({ "channel": "sms", "sender_id": "local-sms", "to": "+919876543210", "body": "Order shipped" })
}

fn post(key: &str, message: Value) -> Request<Body> {
    Request::post("/v1/messages")
        .header("Authorization", format!("Bearer {key}"))
        .header("Idempotency-Key", "order-42")
        .header("Content-Type", "application/json")
        .body(Body::from(message.to_string()))
        .unwrap()
}

async fn json_response(app: &Router, request: Request<Body>, expected: StatusCode) -> Value {
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), expected);
    assert_eq!(response.headers()["content-type"], "application/json");
    serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap()
}

#[tokio::test]
async fn submits_replays_and_reads_only_within_the_authenticated_tenant() {
    let app = app();
    let first = json_response(&app, post("alpha-key", sms()), StatusCode::ACCEPTED).await;
    let replay = json_response(&app, post("alpha-key", sms()), StatusCode::ACCEPTED).await;
    assert_eq!(first, replay);
    assert_eq!(first["status"], "queued");

    let second = json_response(&app, post("beta-key", sms()), StatusCode::ACCEPTED).await;
    assert_ne!(first["message_id"], second["message_id"]);
    let id = first["message_id"].as_str().unwrap();
    let get = |key| {
        Request::get(format!("/v1/messages/{id}"))
            .header("Authorization", format!("Bearer {key}"))
            .body(Body::empty())
            .unwrap()
    };

    let status = json_response(&app, get("alpha-key"), StatusCode::OK).await;
    assert_eq!(
        status,
        json!({ "message_id": id, "channel": "sms", "status": "queued" })
    );
    assert_eq!(
        json_response(&app, get("beta-key"), StatusCode::NOT_FOUND).await["code"],
        "not_found"
    );

    let mut changed = sms();
    changed["body"] = json!("Order cancelled");
    assert_eq!(
        json_response(&app, post("alpha-key", changed), StatusCode::CONFLICT).await["code"],
        "idempotency_conflict"
    );
}

#[tokio::test]
async fn rejects_missing_invalid_and_duplicate_authentication() {
    let app = app();
    for values in [
        &[][..],
        &["Bearer wrong"],
        &["Basic alpha-key"],
        &["Bearer alpha-key", "Bearer beta-key"],
    ] {
        let mut request = Request::get("/v1/messages/msg_a");
        for value in values {
            request = request.header("Authorization", *value);
        }
        let response = app
            .clone()
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(response.headers()[WWW_AUTHENTICATE], "Bearer");
        let body: Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(body["code"], "unauthenticated");
    }
}

#[tokio::test]
async fn maps_invalid_payloads_missing_headers_and_send_policy_to_contract_errors() {
    let app = app();
    let mut invalid = sms();
    invalid["tenant_id"] = json!("beta");
    assert_eq!(
        json_response(&app, post("alpha-key", invalid), StatusCode::BAD_REQUEST).await["code"],
        "invalid_request"
    );

    let mut missing = post("alpha-key", sms());
    missing.headers_mut().remove("idempotency-key");
    assert_eq!(
        json_response(&app, missing, StatusCode::BAD_REQUEST).await["code"],
        "invalid_request"
    );

    let mut wrong_type = post("alpha-key", sms());
    wrong_type.headers_mut().remove("content-type");
    assert_eq!(
        json_response(&app, wrong_type, StatusCode::UNSUPPORTED_MEDIA_TYPE).await["code"],
        "invalid_request"
    );

    let mut oversized = sms();
    oversized["body"] = json!("a".repeat(2 * 1024 * 1024));
    assert_eq!(
        json_response(
            &app,
            post("alpha-key", oversized),
            StatusCode::PAYLOAD_TOO_LARGE
        )
        .await["code"],
        "invalid_request"
    );

    let promotional_email = json!({ "channel": "email", "sender_id": "local-email", "to": "buyer@example.test",
        "purpose": "promotional", "subject": "News", "content": {"type": "text", "body": "Your newsletter"} });
    assert_eq!(
        json_response(
            &app,
            post("alpha-key", promotional_email),
            StatusCode::FORBIDDEN
        )
        .await["code"],
        "forbidden"
    );
}
