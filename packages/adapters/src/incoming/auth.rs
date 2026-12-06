use std::io;

use relay360_core::{
    message::TenantId,
    ports::{SettingsStore, StorageError},
};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

#[derive(Default)]
pub struct ApiKeys {
    keys: Vec<([u8; 32], TenantId)>,
    pub(crate) dashboard: Option<DashboardAuth>,
}

impl ApiKeys {
    pub fn register(&mut self, tenant: TenantId, key: &str) -> Result<(), io::Error> {
        if key.is_empty()
            || !key
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"-._~".contains(&byte))
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "API key must contain only URL-safe token characters",
            ));
        }
        let fingerprint: [u8; 32] = Sha256::digest(key.as_bytes()).into();
        if self.tenant_for_fingerprint(&fingerprint).is_some() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "API key is already registered",
            ));
        }
        self.keys.push((fingerprint, tenant));
        Ok(())
    }

    /// Persist the single-host identity without retaining the API secret in the database.
    pub async fn register_persistent(
        &mut self,
        store: &dyn SettingsStore,
        tenant: TenantId,
        key: &str,
    ) -> Result<(), StorageError> {
        let mut candidate = Self::default();
        candidate.register(tenant.clone(), key)?;
        let fingerprint = candidate.keys[0].0;
        let proposed =
            serde_json::json!({"tenant":tenant.as_str(),"fingerprint":fingerprint.to_vec()});
        let stored = store
            .seed_setting("api_identity", &proposed.to_string())
            .await?;
        if serde_json::from_str::<serde_json::Value>(&stored)? != proposed {
            return Err("API tenant/key does not match persisted identity; retain the original tenant and API key".into());
        }
        self.register(tenant, key)?;
        Ok(())
    }

    pub fn authenticate(&self, authorization: &str) -> Option<TenantId> {
        let (scheme, key) = authorization.split_once(' ')?;
        if !scheme.eq_ignore_ascii_case("bearer") {
            return None;
        }
        let fingerprint: [u8; 32] = Sha256::digest(key.trim_start_matches(' ').as_bytes()).into();
        self.tenant_for_fingerprint(&fingerprint).cloned()
    }

    fn tenant_for_fingerprint(&self, fingerprint: &[u8; 32]) -> Option<&TenantId> {
        self.keys
            .iter()
            .find(|(registered, _)| bool::from(registered.ct_eq(fingerprint)))
            .map(|(_, tenant)| tenant)
    }
}

#[derive(Clone)]
pub struct DashboardAuth {
    pub store: std::sync::Arc<crate::outgoing::repositories::PostgresStore>,
    secret: [u8; 32],
    issuer: String,
}
impl ApiKeys {
    pub fn with_dashboard(
        mut self,
        store: std::sync::Arc<crate::outgoing::repositories::PostgresStore>,
        secret: &str,
        issuer: &str,
    ) -> Result<Self, io::Error> {
        if secret.len() < 64 || issuer.is_empty() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "dashboard requires a 64-character gateway secret and issuer",
            ));
        }
        self.dashboard = Some(DashboardAuth {
            store,
            secret: Sha256::digest(secret.as_bytes()).into(),
            issuer: issuer.into(),
        });
        Ok(self)
    }
    pub(crate) async fn request_tenant(
        &self,
        headers: &axum::http::HeaderMap,
        write: bool,
    ) -> Option<TenantId> {
        if let Some(dashboard) = &self.dashboard {
            if let Some(identity) = dashboard.identity(headers) {
                let workspace = headers.get("x-relay-workspace")?.to_str().ok()?;
                let role = dashboard
                    .store
                    .workspace_role(&identity, workspace)
                    .await
                    .ok()?;
                if write && !role.can_write() {
                    return None;
                }
                return TenantId::new(workspace).ok();
            }
            if headers.contains_key("x-relay-subject") {
                return None;
            }
        }
        let mut values = headers.get_all(axum::http::header::AUTHORIZATION).iter();
        let auth = values.next()?.to_str().ok()?;
        if values.next().is_some() {
            return None;
        }
        if let Some(tenant) = self.authenticate(auth) {
            return Some(tenant);
        }
        let dashboard = self.dashboard.as_ref()?;
        let (scheme, key) = auth.split_once(' ')?;
        if !scheme.eq_ignore_ascii_case("bearer") {
            return None;
        }
        TenantId::new(&dashboard.store.workspace_key_tenant(key).await.ok()??).ok()
    }
}
impl DashboardAuth {
    pub(crate) fn identity(
        &self,
        headers: &axum::http::HeaderMap,
    ) -> Option<crate::outgoing::repositories::workspaces::CustomerIdentity> {
        let single = |name: &str| {
            let mut v = headers.get_all(name).iter();
            let value = v.next()?.to_str().ok()?;
            if v.next().is_some() {
                return None;
            }
            Some(value.to_owned())
        };
        let auth = single("authorization")?;
        let key = auth.strip_prefix("Bearer ")?;
        let fingerprint: [u8; 32] = Sha256::digest(key.as_bytes()).into();
        if !bool::from(self.secret.ct_eq(&fingerprint)) {
            return None;
        }
        let issuer = single("x-relay-issuer")?;
        let subject = single("x-relay-subject")?;
        let email = single("x-relay-email")?;
        if issuer != self.issuer
            || subject.is_empty()
            || subject.len() > 512
            || email.len() > 254
            || !email.contains('@')
            || email.chars().any(char::is_control)
        {
            return None;
        }
        Some(
            crate::outgoing::repositories::workspaces::CustomerIdentity {
                issuer,
                subject,
                email,
            },
        )
    }
}
