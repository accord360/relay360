//! Private dashboard gateway routes; browser identity headers never authenticate directly.
use crate::{
    ApiKeys,
    outgoing::repositories::workspaces::{CustomerIdentity, WorkspaceError},
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use relay360_core::workspaces::WorkspaceAction;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

impl IntoResponse for WorkspaceError {
    fn into_response(self) -> Response {
        let (status, code, message) = match self {
            Self::Forbidden => (
                StatusCode::FORBIDDEN,
                "forbidden",
                "Workspace access is not permitted.",
            ),
            Self::Invalid => (
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "Check the workspace settings or action.",
            ),
            Self::Unavailable => (
                StatusCode::SERVICE_UNAVAILABLE,
                "unavailable",
                "Workspace storage is unavailable.",
            ),
        };
        (status, Json(json!({"code":code,"message":message}))).into_response()
    }
}
fn identity(keys: &ApiKeys, headers: &HeaderMap) -> Result<CustomerIdentity, WorkspaceError> {
    keys.dashboard
        .as_ref()
        .and_then(|d| d.identity(headers))
        .ok_or(WorkspaceError::Forbidden)
}
pub fn router(keys: Arc<ApiKeys>) -> Router {
    Router::new()
        .route("/dashboard/me", get(me))
        .route("/dashboard/workspaces", post(create))
        .route(
            "/dashboard/workspaces/{workspace}",
            get(details).post(action),
        )
        .route("/dashboard/invitations/accept", post(accept))
        .layer(DefaultBodyLimit::max(64 * 1024))
        .with_state(keys)
}
async fn me(
    State(keys): State<Arc<ApiKeys>>,
    headers: HeaderMap,
) -> Result<Json<Value>, WorkspaceError> {
    let identity = identity(&keys, &headers)?;
    Ok(Json(
        keys.dashboard
            .as_ref()
            .ok_or(WorkspaceError::Forbidden)?
            .store
            .customer_me(&identity)
            .await?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Create {
    name: String,
}
async fn create(
    State(keys): State<Arc<ApiKeys>>,
    headers: HeaderMap,
    payload: Result<Json<Create>, JsonRejection>,
) -> Result<Json<Value>, WorkspaceError> {
    let identity = identity(&keys, &headers)?;
    let Json(body) = payload.map_err(|_| WorkspaceError::Invalid)?;
    Ok(Json(
        keys.dashboard
            .as_ref()
            .ok_or(WorkspaceError::Forbidden)?
            .store
            .create_workspace(&identity, &body.name)
            .await?,
    ))
}
async fn details(
    State(keys): State<Arc<ApiKeys>>,
    headers: HeaderMap,
    Path(workspace): Path<String>,
) -> Result<Json<Value>, WorkspaceError> {
    let identity = identity(&keys, &headers)?;
    Ok(Json(
        keys.dashboard
            .as_ref()
            .ok_or(WorkspaceError::Forbidden)?
            .store
            .workspace_details(&identity, &workspace)
            .await?,
    ))
}
async fn action(
    State(keys): State<Arc<ApiKeys>>,
    headers: HeaderMap,
    Path(workspace): Path<String>,
    payload: Result<Json<WorkspaceAction>, JsonRejection>,
) -> Result<Json<Value>, WorkspaceError> {
    let identity = identity(&keys, &headers)?;
    let Json(action) = payload.map_err(|_| WorkspaceError::Invalid)?;
    let store = &keys
        .dashboard
        .as_ref()
        .ok_or(WorkspaceError::Forbidden)?
        .store;
    if let WorkspaceAction::VerifyDomain { domain } = action {
        let challenge = store
            .domain_challenge(&identity, &workspace, &domain)
            .await?;
        // DNS evidence is produced only by the trusted server-side gateway, never copied from browser headers.
        let verified = headers
            .get("x-relay-dns-proof")
            .and_then(|h| h.to_str().ok())
            == Some(challenge.as_str());
        return Ok(Json(
            store
                .record_domain_verification(&identity, &workspace, &domain, &challenge, verified)
                .await?,
        ));
    }
    Ok(Json(
        store
            .workspace_action(&identity, &workspace, action)
            .await?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Accept {
    invitation: String,
}
async fn accept(
    State(keys): State<Arc<ApiKeys>>,
    headers: HeaderMap,
    payload: Result<Json<Accept>, JsonRejection>,
) -> Result<Json<Value>, WorkspaceError> {
    let identity = identity(&keys, &headers)?;
    let Json(body) = payload.map_err(|_| WorkspaceError::Invalid)?;
    Ok(Json(
        keys.dashboard
            .as_ref()
            .ok_or(WorkspaceError::Forbidden)?
            .store
            .accept_invitation(&identity, &body.invitation)
            .await?,
    ))
}
