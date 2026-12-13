use std::{env, error::Error, net::SocketAddr, sync::Arc};

use crate::outgoing::providers::{ChannelAvailability, ConfiguredProviders};
use crate::outgoing::repositories::{MemoryStore, PostgresStore};
use relay360_application::Application;
use relay360_core::{
    message::{Channel, TenantId},
    ports::{PortFuture, PromotionalPermission, SendPolicyStore, StorageError},
};
use relay360_runtime::Dispatcher;

use crate::ApiKeys;

pub struct LocalApi {
    pub listen_addr: SocketAddr,
    pub application: Arc<Application>,
    pub api_keys: ApiKeys,
    pub dispatcher: Option<Arc<Dispatcher>>,
    pub delivery_mode: &'static str,
}

impl LocalApi {
    pub async fn from_env() -> Result<Self, Box<dyn Error + Send + Sync>> {
        let listen_addr = match env::var("RELAY360_BIND") {
            Ok(value) => value.parse()?,
            Err(env::VarError::NotPresent) => SocketAddr::from(([127, 0, 0, 1], 8080)),
            Err(error) => return Err(error.into()),
        };
        if env::var_os("RELAY360_DATABASE").is_some() {
            return Err("SQLite paths in RELAY360_DATABASE are no longer supported; use RELAY360_DATABASE_URL. Existing files are untouched".into());
        }
        let secret = env::var("RELAY360_API_KEY").map_err(|_| "RELAY360_API_KEY is required")?;
        let tenant_name = env::var("RELAY360_TENANT").unwrap_or_else(|_| "local".into());
        let tenant = TenantId::new(&tenant_name)?;
        let mut api_keys = ApiKeys::default();
        let channels = ChannelAvailability::from_env()?;
        let mode = env::var("RELAY360_DELIVERY_MODE").unwrap_or_else(|_| "live".into());
        if !matches!(mode.as_str(), "live" | "simulate") {
            return Err("RELAY360_DELIVERY_MODE must be live or simulate".into());
        }
        let (application, dispatcher) = match (
            env::var("RELAY360_DATABASE_URL"),
            env::var("RELAY360_DELIVERY_CONFIG"),
        ) {
            (Err(env::VarError::NotPresent), Err(env::VarError::NotPresent)) => {
                api_keys.register(tenant, &secret)?;
                (local_application_with_channels(channels), None)
            }
            (Ok(database), Ok(path)) if !database.trim().is_empty() && !path.trim().is_empty() => {
                let store = Arc::new(PostgresStore::connect(&database).await?);
                api_keys
                    .register_persistent(store.as_ref(), tenant, &secret)
                    .await?;
                if let Ok(gateway) = env::var("RELAY360_DASHBOARD_GATEWAY_SECRET") {
                    let issuer = env::var("RELAY360_OIDC_ISSUER")
                        .map_err(|_| "RELAY360_OIDC_ISSUER required for dashboard")?;
                    api_keys = api_keys.with_dashboard(store.clone(), &gateway, &issuer)?;
                }
                let mut providers = ConfiguredProviders::from_database_with_channels(
                    store.clone(),
                    std::path::Path::new(&path),
                    mode == "simulate",
                    channels,
                )
                .await?
                .with_workspace_store(store.clone());
                if let Some(origin) =
                    env::var_os("RELAY360_UNSUBSCRIBE_ORIGIN").filter(|s| !s.is_empty())
                {
                    providers = providers.with_unsubscribe_origin(
                        origin.to_str().ok_or("invalid unsubscribe origin")?,
                    )?;
                }
                let providers = Arc::new(providers);
                (
                    Arc::new(
                        Application::new(store.clone(), providers.clone())
                            .with_templates(store.clone()),
                    ),
                    Some(Arc::new(Dispatcher::new(
                        store,
                        providers.clone(),
                        providers,
                    ))),
                )
            }
            _ => return Err(
                "set both RELAY360_DATABASE_URL and RELAY360_DELIVERY_CONFIG to enable delivery"
                    .into(),
            ),
        };
        Ok(Self {
            listen_addr,
            application,
            api_keys,
            delivery_mode: if dispatcher.is_none() {
                "ephemeral queue only"
            } else if mode == "simulate" {
                "persistent simulated acceptance (no external delivery)"
            } else {
                "persistent live-provider dispatch"
            },
            dispatcher,
        })
    }
}

/// Composes the application with process-local storage and development senders.
pub fn local_application() -> Arc<Application> {
    local_application_with_channels(ChannelAvailability::default())
}

pub fn local_application_with_channels(channels: ChannelAvailability) -> Arc<Application> {
    let store = Arc::new(MemoryStore::default());
    Arc::new(
        Application::new(store.clone(), Arc::new(LocalSendPolicy { channels }))
            .with_templates(store),
    )
}

struct LocalSendPolicy {
    channels: ChannelAvailability,
}

impl SendPolicyStore for LocalSendPolicy {
    fn sender_is_enabled<'a>(
        &'a self,
        _tenant: &'a TenantId,
        sender_id: &'a str,
        channel: Channel,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async move {
            Ok(self.channels.enabled(channel)
                && matches!(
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
