use relay360_core::{
    OPENAPI_V1,
    delivery::{DeliveryStatus, StatusUpdate},
    message::{
        AcceptedStatus, ApiErrorCode, Channel, IdempotencyKey, Message, MessageKey, MessageStatus,
        SendAccepted, SendRequest, ValidatedSubmission,
    },
};
use serde_json::{Value, json};

fn sms() -> Value {
    json!({ "channel": "sms", "sender_id": "orders", "to": "+919876543210", "body": "Order shipped" })
}

#[test]
fn accepts_supported_channel_payloads() {
    let cases = [
        (
            json!({ "channel": "email", "sender_id": "orders", "to": "buyer@example.test",
                "purpose": "transactional", "subject": "Order shipped",
                "content": { "type": "text", "body": "Your order is on its way." } }),
            Channel::Email,
        ),
        (
            json!({ "channel": "email", "sender_id": "news", "to": "buyer@example.test",
                "purpose": "promotional", "subject": "December newsletter",
                "content": { "type": "template", "template_id": "newsletter" } }),
            Channel::Email,
        ),
        (
            json!({ "channel": "whatsapp", "sender_id": "orders", "to": "+919876543210",
                "template_id": "order_shipped", "parameters": { "order": "1024" } }),
            Channel::Whatsapp,
        ),
        (sms(), Channel::Sms),
    ];

    for (payload, channel) in cases {
        let request = serde_json::from_value::<SendRequest>(payload).unwrap();
        assert_eq!(
            ValidatedSubmission::try_from(request)
                .unwrap()
                .request()
                .channel(),
            channel
        );
    }
}

#[test]
fn rejects_mixed_payloads_and_invalid_content() {
    let mut mixed = sms();
    mixed["template_id"] = json!("orders");
    assert!(serde_json::from_value::<SendRequest>(mixed).is_err());

    for (field, value) in [
        ("to", json!("09876543210")),
        ("to", json!("+919876543210\n")),
        ("body", json!(" \n\t")),
        ("body", json!("x".repeat(1601))),
        ("sender_id", json!("sender with spaces")),
    ] {
        let mut payload = sms();
        payload[field] = value;
        let request = serde_json::from_value::<SendRequest>(payload).unwrap();
        assert_eq!(
            ValidatedSubmission::try_from(request).unwrap_err().field,
            field
        );
    }

    let request = serde_json::from_value::<SendRequest>(json!({
        "channel": "email", "sender_id": "orders", "to": "buyer@example.test",
        "purpose": "transactional", "subject": "Order\r\nshipped",
        "content": { "type": "text", "body": "Shipped" }
    }))
    .unwrap();
    assert_eq!(
        ValidatedSubmission::try_from(request).unwrap_err().field,
        "subject"
    );
}

#[test]
fn normalizes_template_parameter_order_and_omitted_parameters() {
    let request = |parameters| {
        let mut payload = json!({ "channel": "whatsapp", "sender_id": "orders",
            "to": "+919876543210", "template_id": "order_shipped" });
        if let Some(parameters) = parameters {
            payload["parameters"] = parameters;
        }
        ValidatedSubmission::try_from(serde_json::from_value::<SendRequest>(payload).unwrap())
            .unwrap()
    };

    assert_eq!(request(None), request(Some(json!({}))));
    assert_ne!(request(None), request(Some(json!({ "order": "1" }))));
    let raw = |parameters: &str| {
        serde_json::from_str::<SendRequest>(&format!(
            r#"{{"channel":"whatsapp","sender_id":"orders","to":"+919876543210","template_id":"orders","parameters":{parameters}}}"#
        )).unwrap()
    };
    assert_eq!(
        raw(r#"{"first":"1","second":"2"}"#),
        raw(r#"{"second":"2","first":"1"}"#)
    );
}

#[test]
fn scopes_message_identity_and_checks_idempotency_header() {
    assert_ne!(
        MessageKey::new("tenant-a", "msg_1").unwrap(),
        MessageKey::new("tenant-b", "msg_1").unwrap()
    );
    assert_eq!(
        IdempotencyKey::new("Order-1024").unwrap().as_str(),
        "Order-1024"
    );
    for invalid in ["", "a b", "key\n", "नमस्ते", &"a".repeat(129)] {
        assert!(IdempotencyKey::new(invalid).is_err());
    }
}

#[test]
fn reconciles_ambiguous_attempts_without_regressing_confirmed_delivery() {
    let mut message = Message::queued(
        MessageKey::new("tenant-a", "msg_1").unwrap(),
        ValidatedSubmission::try_from(serde_json::from_value::<SendRequest>(sms()).unwrap())
            .unwrap(),
    );
    assert!(message.apply(StatusUpdate::AcceptanceUnknown));
    assert_eq!(message.status(), DeliveryStatus::DeliveryUnknown);
    assert!(!message.apply(StatusUpdate::SuppressedBeforeDispatch));
    assert!(message.apply(StatusUpdate::RetryAfterConfirmedRejection));
    assert_eq!(message.status(), DeliveryStatus::Queued);
    assert!(message.apply(StatusUpdate::Delivered));
    assert!(!message.apply(StatusUpdate::Submitted));
    assert!(!message.apply(StatusUpdate::Delivered));
    assert_eq!(message.status(), DeliveryStatus::Delivered);
    assert_eq!(
        serde_json::to_value(MessageStatus::from(&message)).unwrap(),
        json!({
            "message_id": "msg_1", "channel": "sms", "status": "delivered"
        })
    );
}

#[test]
fn openapi_matches_serialized_channels_statuses_and_errors() {
    let api: Value = serde_json::from_str(OPENAPI_V1).unwrap();
    let schemas = &api["components"]["schemas"];
    let statuses = [
        DeliveryStatus::Queued,
        DeliveryStatus::Submitted,
        DeliveryStatus::Delivered,
        DeliveryStatus::Failed,
        DeliveryStatus::Suppressed,
        DeliveryStatus::DeliveryUnknown,
    ];
    let codes = [
        ApiErrorCode::InvalidRequest,
        ApiErrorCode::Unauthenticated,
        ApiErrorCode::Forbidden,
        ApiErrorCode::IdempotencyConflict,
        ApiErrorCode::NotFound,
        ApiErrorCode::Unavailable,
    ];

    assert_eq!(
        schemas["MessageStatus"]["properties"]["channel"]["enum"],
        json!([Channel::Email, Channel::Whatsapp, Channel::Sms])
    );
    assert_eq!(schemas["DeliveryStatus"]["enum"], json!(statuses));
    assert_eq!(
        schemas["ApiError"]["properties"]["code"]["enum"],
        json!(codes)
    );
    assert_eq!(
        schemas["SendAccepted"]["properties"]["status"]["const"],
        json!(AcceptedStatus::Queued)
    );
    assert_eq!(
        serde_json::to_value(SendAccepted {
            message_id: "msg_1".into(),
            status: AcceptedStatus::Queued
        })
        .unwrap(),
        json!({
            "message_id": "msg_1", "status": "queued"
        })
    );

    let header = &api["paths"]["/v1/messages"]["post"]["parameters"][0];
    assert_eq!(header["name"], "Idempotency-Key");
    assert_eq!(header["required"], true);
    assert_eq!(
        api["paths"]["/v1/messages/{messageId}"]["get"]["operationId"],
        "getMessage"
    );
}
