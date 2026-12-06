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
