use std::sync::Arc;

use crate::ApiKeys;
use axum::{
    Extension, Json, Router,
    extract::{
        DefaultBodyLimit, Path, Request, State,
        rejection::{JsonRejection, PathRejection},
    },
    http::{HeaderMap, StatusCode},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use relay360_application::Application;
use relay360_core::message::{MessageStatus, SendAccepted, SendRequest, TenantId};

mod error;

use error::HttpError;

pub fn router(application: Arc<Application>, api_keys: ApiKeys) -> Router {
    let api_keys = Arc::new(api_keys);
    let dashboard = super::dashboard::router(api_keys.clone());
    Router::new()
        .route(
            "/v1/messages",
            post(send_message).layer(DefaultBodyLimit::max(2 * 1024 * 1024)),
        )
        .route("/v1/messages/{messageId}", get(get_message))
        .route(
            "/v1/email-templates",
            get(list_templates).post(save_template),
        )
        .route_layer(middleware::from_fn_with_state(api_keys, require_api_key))
        // Draft preview renders only supplied inputs and never accesses tenant storage.
        .route("/v1/email-templates/preview", post(preview_template))
        .route(
            "/v1/unsubscribe/{token}",
            get(unsubscribe_form).post(unsubscribe),
        )
        .with_state(application)
        .merge(dashboard)
}

async fn require_api_key(
    State(keys): State<Arc<ApiKeys>>,
    mut request: Request,
    next: Next,
) -> Result<Response, HttpError> {
    let tenant = keys
        .request_tenant(
            request.headers(),
            request.method() != axum::http::Method::GET,
        )
        .await
        .ok_or_else(HttpError::unauthenticated)?;
    request.extensions_mut().insert(tenant);
    Ok(next.run(request).await)
}

async fn send_message(
    State(application): State<Arc<Application>>,
    Extension(tenant): Extension<TenantId>,
    headers: HeaderMap,
    body: Result<Json<SendRequest>, JsonRejection>,
) -> Result<(StatusCode, Json<SendAccepted>), HttpError> {
    let mut keys = headers.get_all("idempotency-key").iter();
    let key = keys
        .next()
        .filter(|_| keys.next().is_none())
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| {
            HttpError::invalid_request("exactly one Idempotency-Key header is required")
        })?;
    let Json(request) = body.map_err(HttpError::from_json_rejection)?;
    let response = application.send_message(&tenant, key, request).await?;
    Ok((StatusCode::ACCEPTED, Json(response)))
}

async fn get_message(
    State(application): State<Arc<Application>>,
    Extension(tenant): Extension<TenantId>,
    path: Result<Path<String>, PathRejection>,
) -> Result<Json<MessageStatus>, HttpError> {
    let Path(message_id) = path.map_err(|_| HttpError::invalid_request("invalid message ID"))?;
    Ok(Json(application.get_message(&tenant, &message_id).await?))
}

async fn list_templates(
    State(application): State<Arc<Application>>,
    Extension(tenant): Extension<TenantId>,
) -> Result<Json<Vec<relay360_core::templates::EmailTemplate>>, HttpError> {
    Ok(Json(application.list_templates(&tenant).await?))
}
async fn save_template(
    State(application): State<Arc<Application>>,
    Extension(tenant): Extension<TenantId>,
    body: Result<Json<relay360_core::templates::EmailTemplate>, JsonRejection>,
) -> Result<StatusCode, HttpError> {
    let Json(template) = body.map_err(HttpError::from_json_rejection)?;
    application.save_template(&tenant, template).await?;
    Ok(StatusCode::NO_CONTENT)
}
async fn preview_template(
    body: Result<Json<relay360_core::templates::TemplatePreview>, JsonRejection>,
) -> Result<Json<relay360_core::templates::RenderedEmail>, HttpError> {
    let Json(preview) = body.map_err(HttpError::from_json_rejection)?;
    let mut rendered = preview
        .template
        .render(&preview.values)
        .map_err(relay360_application::ApplicationError::from)?;
    if let Some(branding) = preview.branding {
        branding
            .apply(&mut rendered)
            .map_err(relay360_application::ApplicationError::from)?;
    }
    Ok(Json(rendered))
}

fn unsubscribe_page(status: StatusCode, content: &str) -> Response {
    use axum::response::{Html, IntoResponse};
    let headers = [
        ("cache-control", "no-store"),
        ("referrer-policy", "no-referrer"),
        (
            "content-security-policy",
            "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
        ),
        ("x-robots-tag", "noindex"),
    ];
    (status, headers, Html(format!(r#"<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences</title><main><h1>Email preferences</h1>{content}</main></html>"#))).into_response()
}

async fn unsubscribe_form() -> Response {
    unsubscribe_page(
        StatusCode::OK,
        r#"<p>Stop all emails from this organization, including account verification and password resets?</p><form method="post"><button>Unsubscribe from all emails</button></form>"#,
    )
}

async fn unsubscribe(
    State(application): State<Arc<Application>>,
    Path(token): Path<String>,
) -> Response {
    if token.len() == 48 && token.bytes().all(|b| b.is_ascii_hexdigit()) {
        match application.unsubscribe(&token).await {
            Ok(true) => {
                return unsubscribe_page(
                    StatusCode::OK,
                    "<p>You have unsubscribed from all emails from this organization.</p>",
                );
            }
            Err(_) => {
                return unsubscribe_page(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "<p>Could not save your preference. Please try again.</p>",
                );
            }
            Ok(false) => {}
        }
    }
    unsubscribe_page(
        StatusCode::NOT_FOUND,
        "<p>This unsubscribe link is invalid.</p>",
    )
}
