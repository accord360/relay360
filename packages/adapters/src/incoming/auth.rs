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
