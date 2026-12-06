use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode, header::WWW_AUTHENTICATE},
};
use relay360_adapters::{
    ApiKeys, local_application, local_application_with_channels,
    outgoing::providers::ChannelAvailability,
};
use relay360_core::message::TenantId;
use serde_json::{Value, json};
use tower::ServiceExt;

fn app() -> Router {
    let mut keys = ApiKeys::default();
    keys.register(TenantId::new("alpha").unwrap(), "alpha-key")
        .unwrap();
    keys.register(TenantId::new("beta").unwrap(), "beta-key")
        .unwrap();
    relay360_api::router(
        local_application_with_channels(ChannelAvailability {
            sms: true,
            whatsapp: true,
        }),
        keys,
    )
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

#[tokio::test]
async fn default_api_rejects_phone_channels_before_acceptance() {
    let mut keys = ApiKeys::default();
    keys.register(TenantId::new("alpha").unwrap(), "alpha-key")
        .unwrap();
    let default_app = relay360_api::router(local_application(), keys);
    for payload in [
        sms(),
        json!({"channel":"whatsapp","sender_id":"local-whatsapp","to":"+15555550101","template_id":"order","parameters":{"name":"Ada","order_number":"42"}}),
    ] {
        assert_eq!(
            json_response(
                &default_app,
                post("alpha-key", payload),
                StatusCode::FORBIDDEN
            )
            .await["code"],
            "forbidden"
        );
    }
    let email = json!({"channel":"email","sender_id":"local-email","to":"fixture@relay360.test","purpose":"transactional","subject":"Internal email","content":{"type":"text","body":"Fixture"}});
    assert_eq!(
        json_response(&default_app, post("alpha-key", email), StatusCode::ACCEPTED).await["status"],
        "queued"
    );
}

fn template_request(path: &str, key: &str, payload: Option<Value>) -> Request<Body> {
    let mut request = Request::builder()
        .method(if payload.is_some() { "POST" } else { "GET" })
        .uri(path)
        .header("Authorization", format!("Bearer {key}"));
    if payload.is_some() {
        request = request.header("Content-Type", "application/json");
    }
    request
        .body(payload.map_or(Body::empty(), |p| Body::from(p.to_string())))
        .unwrap()
}
#[tokio::test]
async fn tenant_templates_preview_replay_and_validation() {
    let app = app();
    let mut template = json!({"name":"confirm","subject":"Hello {{name}}","format":"html","body":"<p>{{name}}</p><a href=\"{{url:link}}\">Confirm</a>"});
    assert_eq!(
        app.clone()
            .oneshot(template_request(
                "/v1/email-templates",
                "alpha-key",
                Some(template.clone())
            ))
            .await
            .unwrap()
            .status(),
        StatusCode::NO_CONTENT
    );
    let list = json_response(
        &app,
        template_request("/v1/email-templates", "alpha-key", None),
        StatusCode::OK,
    )
    .await;
    assert_eq!(list, json!([template.clone()]));
    assert_eq!(
        json_response(
            &app,
            template_request("/v1/email-templates", "beta-key", None),
            StatusCode::OK
        )
        .await,
        json!([])
    );
    let values = json!({"name":"<Alex>","link":"https://example.test/confirm"});
    let preview = json_response(
        &app,
        template_request(
            "/v1/email-templates/preview",
            "alpha-key",
            Some(json!({"template":template,"values":values})),
        ),
        StatusCode::OK,
    )
    .await;
    assert_eq!(preview["subject"], "Hello <Alex>");
    assert!(
        preview["content"]["body"]
            .as_str()
            .unwrap()
            .contains("&lt;Alex&gt;")
    );
    let send = json!({"channel":"email","sender_id":"local-email","to":"fixture@example.test","purpose":"transactional","content":{"type":"saved_template","name":"confirm","values":values}});
    json_response(&app, post("beta-key", send.clone()), StatusCode::NOT_FOUND).await;
    let first = json_response(&app, post("alpha-key", send.clone()), StatusCode::ACCEPTED).await;
    template["subject"] = json!("Changed {{different}}");
    assert_eq!(
        app.clone()
            .oneshot(template_request(
                "/v1/email-templates",
                "alpha-key",
                Some(template.clone())
            ))
            .await
            .unwrap()
            .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        json_response(&app, post("alpha-key", send.clone()), StatusCode::ACCEPTED).await,
        first
    );
    let mut changed = send.clone();
    changed["content"]["values"]["name"] = json!("Other");
    json_response(&app, post("alpha-key", changed), StatusCode::CONFLICT).await;
    let mut new = post("alpha-key", send);
    new.headers_mut()
        .insert("Idempotency-Key", "new-key".parse().unwrap());
    json_response(&app, new, StatusCode::BAD_REQUEST).await;
    let mut unauth = template_request(
        "/v1/email-templates/preview",
        "wrong",
        Some(json!({"template":template,"values":{}})),
    );
    unauth.headers_mut().remove("Authorization");
    json_response(&app, unauth, StatusCode::BAD_REQUEST).await;
    template["body"] = json!("<a href=\"{{name}}\">bad</a>");
    json_response(
        &app,
        template_request("/v1/email-templates", "alpha-key", Some(template)),
        StatusCode::BAD_REQUEST,
    )
    .await;
}

#[tokio::test]
async fn public_draft_preview_preserves_rendering_validation_and_private_routes() {
    let app = app();
    let draft = json!({"name":"draft","subject":"Hi {{name}}","format":"html","body":"<p>{{name}}</p><a href=\"{{url:link}}\">Confirm</a>"});
    let payload =
        json!({"template":draft,"values":{"name":"<Alex>","link":"https://example.test/confirm"}});
    let anonymous = |payload: Value| {
        let mut request = template_request("/v1/email-templates/preview", "unused", Some(payload));
        request.headers_mut().remove("Authorization");
        request
    };
    let rendered = json_response(&app, anonymous(payload.clone()), StatusCode::OK).await;
    assert_eq!(rendered["subject"], "Hi <Alex>");
    assert!(
        rendered["content"]["body"]
            .as_str()
            .unwrap()
            .contains("&lt;Alex&gt;")
    );
    assert_eq!(
        rendered,
        json_response(
            &app,
            template_request(
                "/v1/email-templates/preview",
                "wrong",
                Some(payload.clone())
            ),
            StatusCode::OK
        )
        .await
    );
    let mut text = payload.clone();
    text["template"]["format"] = json!("text");
    text["template"]["body"] = json!("Welcome {{name}}");
    text["values"] = json!({"name":"Alex"});
    let result = json_response(&app, anonymous(text), StatusCode::OK).await;
    assert_eq!(result["content"]["body"], "Welcome Alex");
    for invalid in [
        json!({"template":draft,"values":{}}),
        json!({"template":draft,"values":{"name":"Alex","link":"javascript:alert(1)"}}),
        json!({"template":draft,"values":{"name":"Alex\nBcc: other@example.test","link":"https://example.test"}}),
        json!({"template":draft,"values":{"name":"Alex","link":"https://example.test","extra":"bad"}}),
        json!({"template":{"name":"draft","subject":"Hi","format":"html","body":"<a href=\"{{name}}\">Bad</a>"},"values":{"name":"Alex"}}),
        json!({"template":draft,"values":{"name":123,"link":"https://example.test"}}),
    ] {
        json_response(&app, anonymous(invalid), StatusCode::BAD_REQUEST).await;
    }
    // Preview does not create any template, including the supplied name.
    assert_eq!(
        json_response(
            &app,
            template_request("/v1/email-templates", "alpha-key", None),
            StatusCode::OK
        )
        .await,
        json!([])
    );
    for key in [None, Some("wrong")] {
        for mut request in [
            template_request("/v1/email-templates", "wrong", None),
            template_request("/v1/email-templates", "wrong", Some(draft.clone())),
            post("wrong", sms()),
            Request::get("/v1/messages/msg_private")
                .header("Authorization", "Bearer wrong")
                .body(Body::empty())
                .unwrap(),
        ] {
            if key.is_none() {
                request.headers_mut().remove("Authorization");
            }
            json_response(&app, request, StatusCode::UNAUTHORIZED).await;
        }
    }
    let mut oversized = payload;
    oversized["template"]["body"] = json!("x".repeat(2 * 1024 * 1024 + 1));
    json_response(&app, anonymous(oversized), StatusCode::PAYLOAD_TOO_LARGE).await;
    let mut wrong_type = anonymous(json!({}));
    wrong_type
        .headers_mut()
        .insert("Content-Type", "text/plain".parse().unwrap());
    json_response(&app, wrong_type, StatusCode::UNSUPPORTED_MEDIA_TYPE).await;
}
