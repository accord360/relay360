use std::{env, error::Error, net::SocketAddr, sync::Arc};

use relay360_application::Application;
use relay360_core::{
    message::{Channel, TenantId},
    ports::{PortFuture, PromotionalPermission, SendPolicyStore, StorageError},
};
use relay360_storage::MemoryStore;

use crate::ApiKeys;

pub struct LocalApi {
    pub listen_addr: SocketAddr,
    pub application: Arc<Application>,
    pub api_keys: ApiKeys,
}

impl LocalApi {
    pub fn from_env() -> Result<Self, Box<dyn Error + Send + Sync>> {
        let listen_addr = match env::var("RELAY360_BIND") {
            Ok(value) => value.parse()?,
            Err(env::VarError::NotPresent) => SocketAddr::from(([127, 0, 0, 1], 8080)),
            Err(error) => return Err(error.into()),
        };
        let secret = env::var("RELAY360_API_KEY").map_err(|_| "RELAY360_API_KEY is required")?;
        let tenant = TenantId::new("local")?;
        let mut api_keys = ApiKeys::default();
        api_keys.register(tenant, &secret)?;
        Ok(Self {
            listen_addr,
            application: local_application(),
            api_keys,
        })
    }
}

/// Composes the application with process-local storage and development senders.
pub fn local_application() -> Arc<Application> {
    Arc::new(Application::new(
        Arc::new(MemoryStore::default()),
        Arc::new(LocalSendPolicy),
    ))
}

struct LocalSendPolicy;

impl SendPolicyStore for LocalSendPolicy {
    fn sender_is_enabled<'a>(
        &'a self,
        _tenant: &'a TenantId,
        sender_id: &'a str,
        channel: Channel,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async move {
            Ok(matches!(
                (channel, sender_id),
                (Channel::Email, "local-email")
                    | (Channel::Whatsapp, "local-whatsapp")
                    | (Channel::Sms, "local-sms")
            ))
        })
    }

    fn promotional_permission<'a>(
        &'a self,
        _tenant: &'a TenantId,
        _recipient: &'a str,
    ) -> PortFuture<'a, Result<PromotionalPermission, StorageError>> {
        Box::pin(async { Ok(PromotionalPermission::NoConsent) })
    }
}
