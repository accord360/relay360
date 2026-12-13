//! Server-side provider mappings and reloadable tenant policy. No credentials enter core.
use relay360_core::{
    delivery::{DeliveryAttempt, SubmissionOutcome},
    message::{Channel, EmailContent, EmailPurpose, SendRequest, TenantId, ValidatedSubmission},
    ports::{
        ChannelGateway, PortFuture, PromotionalPermission, SendPolicyStore, SettingsStore,
        StorageError,
    },
};
use reqwest::{Client, Response, redirect::Policy};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashSet},
    env, fs,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

/// Operator-controlled phone gates. Defaults are safe for internal SMTP email only.
#[derive(Clone, Copy, Default)]
pub struct ChannelAvailability {
    pub sms: bool,
    pub whatsapp: bool,
}
impl ChannelAvailability {
    pub fn enabled(self, channel: Channel) -> bool {
        match channel {
            Channel::Email => true,
            Channel::Sms => self.sms,
            Channel::Whatsapp => self.whatsapp,
        }
    }
    pub fn from_env() -> Result<Self, StorageError> {
        fn flag(name: &str) -> Result<bool, StorageError> {
            match env::var(name) {
                Ok(value) if value == "true" => Ok(true),
                Ok(value) if value == "false" => Ok(false),
                Err(env::VarError::NotPresent) => Ok(false),
                _ => Err(format!("{name} must be true or false").into()),
            }
        }
        Ok(Self {
            sms: flag("RELAY360_ENABLE_SMS")?,
            whatsapp: flag("RELAY360_ENABLE_WHATSAPP")?,
        })
    }
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Configuration {
    /// Demo policies cannot be used by live-provider constructors.
    #[serde(default)]
    pub simulation_only: bool,
    pub senders: Vec<Sender>,
    #[serde(default)]
    pub permissions: Vec<Permission>,
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sender {
    pub tenant: String,
    pub id: String,
    pub verified: bool,
    pub provider: Provider,
}
#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Provider {
    Smtp(super::smtp::SmtpConfiguration),
    Sendgrid {
        api_key_env: String,
        from: String,
        #[serde(default)]
        unsubscribe_group_id: Option<u64>,
        #[serde(default)]
        templates: BTreeMap<String, EmailTemplate>,
    },
    Gupshup {
        api_key_env: String,
        source: String,
        app_name: String,
        templates: BTreeMap<String, WhatsappTemplate>,
    },
    Twilio {
        account_sid: String,
        auth_token_env: String,
        from: String,
    },
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EmailTemplate {
    pub id: String,
    #[serde(default)]
    pub parameters: Vec<String>,
    /// Operator attests that the approved dynamic template includes the ASM unsubscribe link.
    #[serde(default)]
    pub has_unsubscribe_link: bool,
    /// The template displays the reserved Relay360 opt-out URL.
    #[serde(default)]
    pub has_relay360_unsubscribe_link: bool,
}
#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TemplateCategory {
    Utility,
    Authentication,
    Marketing,
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WhatsappTemplate {
    pub id: String,
    pub category: TemplateCategory,
    pub approved: bool,
    /// Explicit positional order in the provider's approved text template.
    #[serde(default)]
    pub parameters: Vec<String>,
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Permission {
    pub tenant: String,
    pub channel: Channel,
    pub recipient: String,
    pub consented: bool,
    #[serde(default)]
    pub promotional: bool,
    #[serde(default)]
    pub suppressed: bool,
}
impl Provider {
    fn channel(&self) -> Channel {
        match self {
            Self::Sendgrid { .. } | Self::Smtp(_) => Channel::Email,
            Self::Gupshup { .. } => Channel::Whatsapp,
            Self::Twilio { .. } => Channel::Sms,
        }
    }
    fn credential(&self) -> Option<&str> {
        match self {
            Self::Sendgrid { api_key_env, .. } | Self::Gupshup { api_key_env, .. } => {
                Some(api_key_env)
            }
            Self::Twilio { auth_token_env, .. } => Some(auth_token_env),
            Self::Smtp(_) => None,
        }
    }
}
fn exact_parameters(names: &[String], values: &BTreeMap<String, String>) -> bool {
    names.len() == values.len()
        && names
            .iter()
            .all(|name| values.get(name).is_some_and(|v| !v.trim().is_empty()))
}
fn phone(value: &str) -> bool {
    value.starts_with('+')
        && (3..=16).contains(&value.len())
        && value.as_bytes()[1] != b'0'
        && value[1..].bytes().all(|c| c.is_ascii_digit())
}
impl Configuration {
    pub fn read(path: &Path) -> Result<Self, StorageError> {
        let config: Self = serde_json::from_slice(&fs::read(path)?)?;
        config.validate()?;
        Ok(config)
    }
    pub fn validate(&self) -> Result<(), StorageError> {
        let mut identities = HashSet::new();
        for sender in &self.senders {
            TenantId::new(&sender.tenant)?;
            TenantId::new(&sender.id)?;
            if !identities.insert((&sender.tenant, &sender.id)) {
                return Err("duplicate sender identity".into());
            }
            if sender.provider.credential().is_some_and(str::is_empty) {
                return Err("credential environment reference is required".into());
            }
            match &sender.provider {
                Provider::Smtp(config) => config.validate()?,
                Provider::Sendgrid {
                    from,
                    unsubscribe_group_id,
                    templates,
                    ..
                } => {
                    let req = SendRequest::Email {
                        sender_id: sender.id.clone(),
                        to: from.clone(),
                        purpose: EmailPurpose::Transactional,
                        subject: "validate".into(),
                        content: EmailContent::Text {
                            body: "validate".into(),
                        },
                    };
                    ValidatedSubmission::try_from(req)?;
                    if *unsubscribe_group_id == Some(0) {
                        return Err("unsubscribe group must be positive".into());
                    }
                    for (alias, t) in templates {
                        validate_template(alias, &t.id, &t.parameters)?;
                        if !t.id.starts_with("d-")
                            || t.parameters
                                .iter()
                                .any(|name| name == "subject" || name == "relay360_unsubscribe_url")
                        {
                            return Err(
                                "email templates must be dynamic; subject and relay360_unsubscribe_url are reserved".into()
                            );
                        }
                    }
                }
                Provider::Gupshup {
                    source,
                    app_name,
                    templates,
                    ..
                } => {
                    if !phone(source) || app_name.trim().is_empty() {
                        return Err("invalid WhatsApp source or app name".into());
                    }
                    for (alias, t) in templates {
                        validate_template(alias, &t.id, &t.parameters)?;
                        if t.category == TemplateCategory::Authentication && t.parameters.len() != 1
                        {
                            return Err(
                                "authentication templates require exactly one code parameter"
                                    .into(),
                            );
                        }
                    }
                }
                Provider::Twilio {
                    account_sid, from, ..
                } => {
                    if !account_sid.starts_with("AC")
                        || account_sid.len() != 34
                        || !account_sid[2..].bytes().all(|c| c.is_ascii_hexdigit())
                        || !phone(from)
                    {
                        return Err("invalid Twilio account SID or source".into());
                    }
                }
            }
        }
        Ok(())
    }
    fn sender(&self, tenant: &str, id: &str, channel: Channel) -> Option<&Sender> {
        self.senders.iter().find(|s| {
            s.tenant == tenant && s.id == id && s.verified && s.provider.channel() == channel
        })
    }
    fn permission(
        &self,
        tenant: &str,
        channel: Channel,
        to: &str,
        promotion: bool,
    ) -> PromotionalPermission {
        let matching = self
            .permissions
            .iter()
            .filter(|p| p.tenant == tenant && p.channel == channel && p.recipient == to)
            .collect::<Vec<_>>();
        if matching.iter().any(|p| p.suppressed) {
            PromotionalPermission::Suppressed
        } else if matching
            .iter()
            .any(|p| p.consented && (!promotion || p.promotional))
        {
            PromotionalPermission::Consented
        } else {
            PromotionalPermission::NoConsent
        }
    }
    fn allows(&self, tenant: &str, request: &SendRequest, require_link: bool) -> bool {
        let Some(sender) = self.sender(tenant, request.sender_id(), request.channel()) else {
            return false;
        };
        match (request, &sender.provider) {
            (
                SendRequest::Email {
                    purpose: EmailPurpose::Transactional,
                    content: EmailContent::Text { .. } | EmailContent::Html { .. },
                    ..
                },
                Provider::Smtp(_),
            ) => true,
            (
                SendRequest::Email {
                    purpose, content, ..
                },
                Provider::Sendgrid {
                    unsubscribe_group_id,
                    templates,
                    ..
                },
            ) => {
                let promo = *purpose == EmailPurpose::Promotional;
                if promo && unsubscribe_group_id.is_none() {
                    return false;
                }
                match content {
                    EmailContent::Template {
                        template_id,
                        parameters,
                    } => templates.get(template_id).is_some_and(|t| {
                        exact_parameters(&t.parameters, parameters)
                            && (!promo || t.has_unsubscribe_link)
                            && (!require_link || t.has_relay360_unsubscribe_link)
                    }),
                    _ => true,
                }
            }
            (
                SendRequest::Whatsapp {
                    to,
                    template_id,
                    parameters,
                    ..
                },
                Provider::Gupshup { templates, .. },
            ) => templates.get(template_id).is_some_and(|t| {
                t.approved
                    && exact_parameters(&t.parameters, parameters)
                    && self.permission(
                        tenant,
                        Channel::Whatsapp,
                        to,
                        t.category == TemplateCategory::Marketing,
                    ) == PromotionalPermission::Consented
            }),
            (SendRequest::Sms { .. }, Provider::Twilio { .. }) => true,
            _ => false,
        }
    }
}
fn validate_template(alias: &str, id: &str, parameters: &[String]) -> Result<(), StorageError> {
    TenantId::new(alias)?;
    let names = parameters.iter().collect::<HashSet<_>>();
    if id.trim().is_empty()
        || names.len() != parameters.len()
        || parameters.iter().any(|p| p.trim().is_empty())
    {
        return Err("invalid template mapping".into());
    }
    Ok(())
}

/// Policy is read from its source on every gate, including immediately before dispatch.
enum ConfigurationSource {
    File(PathBuf),
    Database(Arc<dyn SettingsStore>),
}
impl ConfigurationSource {
    async fn read(&self) -> Result<Configuration, StorageError> {
        match self {
            Self::File(path) => Configuration::read(path),
            Self::Database(store) => {
                let raw = store
                    .setting("delivery_policy")
                    .await?
                    .ok_or("missing persisted delivery policy")?;
                let config: Configuration = serde_json::from_str(&raw)?;
                config.validate()?;
                Ok(config)
            }
        }
    }
}
/// Explicitly imports policy; ordinary restart never overwrites the existing record.
pub async fn import_policy(store: &dyn SettingsStore, path: &Path) -> Result<(), StorageError> {
    let raw = fs::read_to_string(path)?;
    let config: Configuration = serde_json::from_str(&raw)?;
    config.validate()?;
    store.replace_setting("delivery_policy", &raw).await
}

pub struct ConfiguredProviders {
    unsubscribe_origin: Option<String>,
    workspace_store: Option<Arc<super::repositories::PostgresStore>>,
    configuration: ConfigurationSource,
    simulated: bool,
    channels: ChannelAvailability,
    client: Client,
    endpoints: Endpoints,
    credentials: Arc<dyn Credentials>,
}
pub trait Credentials: Send + Sync {
    fn resolve(&self, name: &str) -> Option<String>;
}
struct Environment;
impl Credentials for Environment {
    fn resolve(&self, name: &str) -> Option<String> {
        env::var(name).ok()
    }
}
fn credential(source: &dyn Credentials, name: &str) -> Result<String, StorageError> {
    let value = source
        .resolve(name)
        .ok_or("missing provider credential environment variable")?;
    if value.trim().is_empty() || reqwest::header::HeaderValue::from_str(&value).is_err() {
        return Err("invalid provider credential".into());
    }
    Ok(value)
}
/// Override only for local fixtures. Production bootstrap always uses defaults.
pub struct Endpoints {
    pub sendgrid: String,
    pub gupshup: String,
    pub twilio: String,
}
impl Default for Endpoints {
    fn default() -> Self {
        Self {
            sendgrid: "https://api.sendgrid.com/v3/mail/send".into(),
            gupshup: "https://api.gupshup.io/wa/api/v1/template/msg".into(),
            twilio: "https://api.twilio.com/2010-04-01/Accounts/".into(),
        }
    }
}
impl ConfiguredProviders {
    pub fn new(path: impl Into<PathBuf>) -> Result<Self, StorageError> {
        Self::with_endpoints(path, Endpoints::default())
    }
    pub fn with_endpoints(
        path: impl Into<PathBuf>,
        endpoints: Endpoints,
    ) -> Result<Self, StorageError> {
        Self::with_credentials(path, endpoints, Arc::new(Environment))
    }
    pub fn with_credentials(
        path: impl Into<PathBuf>,
        endpoints: Endpoints,
        credentials: Arc<dyn Credentials>,
    ) -> Result<Self, StorageError> {
        Self::with_credentials_and_channels(
            path,
            endpoints,
            credentials,
            ChannelAvailability::default(),
        )
    }
    /// Explicit opt-in for custom hosts and isolated provider fixtures.
    pub fn with_credentials_and_channels(
        path: impl Into<PathBuf>,
        endpoints: Endpoints,
        credentials: Arc<dyn Credentials>,
        channels: ChannelAvailability,
    ) -> Result<Self, StorageError> {
        let path = path.into();
        let config = Configuration::read(&path)?;
        Self::build(
            config,
            ConfigurationSource::File(path),
            endpoints,
            credentials,
            false,
            channels,
        )
    }
    pub async fn from_database(
        store: Arc<dyn SettingsStore>,
        bootstrap: &Path,
        simulated: bool,
    ) -> Result<Self, StorageError> {
        Self::from_database_with_channels(
            store,
            bootstrap,
            simulated,
            ChannelAvailability::default(),
        )
        .await
    }
    pub async fn from_database_with_channels(
        store: Arc<dyn SettingsStore>,
        bootstrap: &Path,
        simulated: bool,
        channels: ChannelAvailability,
    ) -> Result<Self, StorageError> {
        if store.setting("delivery_policy").await?.is_none() {
            let raw = fs::read_to_string(bootstrap)?;
            let config: Configuration = serde_json::from_str(&raw)?;
            config.validate()?;
            store.seed_setting("delivery_policy", &raw).await?;
        }
        let source = ConfigurationSource::Database(store);
        let config = source.read().await?;
        Self::build(
            config,
            source,
            Endpoints::default(),
            Arc::new(Environment),
            simulated,
            channels,
        )
    }
    fn build(
        config: Configuration,
        configuration: ConfigurationSource,
        endpoints: Endpoints,
        credentials: Arc<dyn Credentials>,
        simulated: bool,
        channels: ChannelAvailability,
    ) -> Result<Self, StorageError> {
        if !simulated {
            if config.simulation_only {
                return Err("simulation-only policy cannot enable live providers".into());
            }
            for sender in &config.senders {
                if !channels.enabled(sender.provider.channel()) {
                    continue;
                }
                if let Some(name) = sender.provider.credential() {
                    credential(credentials.as_ref(), name)?;
                }
                if let Provider::Smtp(config) = &sender.provider {
                    config.check_credentials(credentials.as_ref())?;
                }
            }
        }
        let client = Client::builder()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(5))
            .build()?;
        Ok(Self {
            unsubscribe_origin: None,
            workspace_store: None,
            configuration,
            simulated,
            channels,
            client,
            endpoints,
            credentials,
        })
    }
    pub fn with_unsubscribe_origin(mut self, origin: &str) -> Result<Self, StorageError> {
        let url = reqwest::Url::parse(origin)?;
        if self.workspace_store.is_none()
            || url.scheme() != "https"
            || url.origin().ascii_serialization() != origin.trim_end_matches('/')
        {
            return Err("unsubscribe requires PostgreSQL and a canonical HTTPS origin".into());
        }
        self.unsubscribe_origin = Some(url.origin().ascii_serialization());
        Ok(self)
    }

    pub fn with_workspace_store(mut self, store: Arc<super::repositories::PostgresStore>) -> Self {
        self.workspace_store = Some(store);
        self
    }
    async fn read_configuration(&self) -> Result<Configuration, StorageError> {
        let mut config = self.configuration.read().await?;
        if !self.simulated {
            if let Some(store) = &self.workspace_store {
                for sender in &mut config.senders {
                    let from = match &sender.provider {
                        Provider::Smtp(s) => Some(s.from.as_str()),
                        Provider::Sendgrid { from, .. } => Some(from.as_str()),
                        _ => None,
                    };
                    if let Some(from) = from {
                        sender.verified &=
                            store.workspace_sender_allowed(&sender.tenant, from).await?;
                    }
                }
            } else if config.senders.iter().any(|s| s.tenant.starts_with("ws_")) {
                return Err("workspace senders require a durable verification store".into());
            }
        }
        if config.simulation_only && !self.simulated {
            return Err("simulation-only policy cannot enable live providers".into());
        }
        Ok(config)
    }
    async fn send(
        &self,
        attempt: &DeliveryAttempt,
        submission: &ValidatedSubmission,
    ) -> SubmissionOutcome {
        if !self.channels.enabled(submission.request().channel()) {
            return SubmissionOutcome::RejectedPermanent;
        }
        let Ok(config) = self.read_configuration().await else {
            return SubmissionOutcome::RejectedPermanent;
        };
        let request = submission.request();
        let tenant = attempt.message_key.tenant_id();
        // Repeat channel policy here so a changed configuration cannot bypass the runtime gate.
        if !config.allows(tenant, request, self.unsubscribe_origin.is_some()) {
            return SubmissionOutcome::RejectedPermanent;
        }
        let Some(sender) = config.sender(tenant, request.sender_id(), request.channel()) else {
            return SubmissionOutcome::RejectedPermanent;
        };
        if self.simulated {
            // Explicit offline mode never reaches a provider HTTP request or resolves secrets.
            // The same channel/consent checks still apply.
            if let SendRequest::Email {
                to,
                purpose: EmailPurpose::Promotional,
                ..
            } = request
                && config.permission(tenant, Channel::Email, to, true)
                    != PromotionalPermission::Consented
            {
                return SubmissionOutcome::RejectedPermanent;
            }
            return SubmissionOutcome::Accepted {
                provider_message_id: format!("simulated_{}", attempt.attempt_id),
            };
        }
        let link = match (&self.unsubscribe_origin, &self.workspace_store, request) {
            (Some(origin), Some(store), SendRequest::Email { to, .. }) => {
                match store.email_token(tenant, to).await {
                    Ok(Some(token)) => Some(format!("{origin}/v1/unsubscribe/{token}")),
                    Ok(None) => return SubmissionOutcome::Suppressed,
                    Err(_) => return SubmissionOutcome::RejectedRetryable,
                }
            }
            _ => None,
        };
        if let Provider::Smtp(config) = &sender.provider {
            return config
                .send(attempt, request, self.credentials.as_ref(), link.as_deref())
                .await;
        }
        let Some(name) = sender.provider.credential() else {
            return SubmissionOutcome::RejectedPermanent;
        };
        let Ok(secret) = credential(self.credentials.as_ref(), name) else {
            return SubmissionOutcome::RejectedPermanent;
        };
        let response = match (request, &sender.provider) {
            (
                SendRequest::Email {
                    to,
                    purpose,
                    subject,
                    content,
                    ..
                },
                Provider::Sendgrid {
                    from,
                    unsubscribe_group_id,
                    templates,
                    ..
                },
            ) => {
                let promo = *purpose == EmailPurpose::Promotional;
                if promo
                    && config.permission(tenant, Channel::Email, to, true)
                        != PromotionalPermission::Consented
                {
                    return SubmissionOutcome::RejectedPermanent;
                }
                let mut payload = json!({"from":{"email":from},"subject":subject,"personalizations":[{"to":[{"email":to}],"custom_args":{"relay360_message_id":attempt.message_key.message_id(),"relay360_attempt_id":attempt.attempt_id}}]});
                if promo {
                    payload["asm"] = json!({"group_id":unsubscribe_group_id});
                }
                match content {
                    EmailContent::SavedTemplate { .. } => {
                        return SubmissionOutcome::RejectedPermanent;
                    }
                    EmailContent::Text { body } | EmailContent::Html { body } => {
                        let html = matches!(content, EmailContent::Html { .. });
                        let url = link
                            .as_deref()
                            .or_else(|| promo.then_some("<%asm_group_unsubscribe_raw_url%>"));
                        let mime = if html { "text/html" } else { "text/plain" };
                        payload["content"] =
                            json!([{"type":mime,"value":email_body(body,html,url)}]);
                    }
                    EmailContent::Template {
                        template_id,
                        parameters,
                    } => {
                        payload["personalizations"][0]["dynamic_template_data"] = json!(parameters);
                        if let Some(url) = &link {
                            payload["personalizations"][0]["dynamic_template_data"]["relay360_unsubscribe_url"] =
                                json!(url);
                        }
                        payload["template_id"] = json!(templates[template_id].id);
                        payload["personalizations"][0]["dynamic_template_data"]["subject"] =
                            json!(subject);
                    }
                }
                self.client
                    .post(&self.endpoints.sendgrid)
                    .bearer_auth(secret)
                    .json(&payload)
                    .send()
                    .await
            }
            (
                SendRequest::Whatsapp {
                    to,
                    template_id,
                    parameters,
                    ..
                },
                Provider::Gupshup {
                    source,
                    app_name,
                    templates,
                    ..
                },
            ) => {
                let template = &templates[template_id];
                let mut values = template
                    .parameters
                    .iter()
                    .map(|name| &parameters[name])
                    .collect::<Vec<_>>();
                // Gupshup requires the verification code twice: body and OTP button.
                if template.category == TemplateCategory::Authentication {
                    values.push(values[0]);
                }
                let Ok(mut key) = reqwest::header::HeaderValue::from_str(&secret) else {
                    return SubmissionOutcome::RejectedPermanent;
                };
                key.set_sensitive(true);
                self.client
                    .post(&self.endpoints.gupshup)
                    .header("apikey", key)
                    .form(&[
                        ("channel", "whatsapp".to_owned()),
                        ("source", source.trim_start_matches('+').to_owned()),
                        ("destination", to.trim_start_matches('+').to_owned()),
                        ("src.name", app_name.clone()),
                        (
                            "template",
                            json!({"id":template.id,"params":values}).to_string(),
                        ),
                    ])
                    .send()
                    .await
            }
            (
                SendRequest::Sms { to, body, .. },
                Provider::Twilio {
                    account_sid, from, ..
                },
            ) => {
                self.client
                    .post(format!(
                        "{}{account_sid}/Messages.json",
                        self.endpoints.twilio
                    ))
                    .basic_auth(account_sid, Some(secret))
                    .form(&[("From", from), ("To", to), ("Body", body)])
                    .send()
                    .await
            }
            _ => return SubmissionOutcome::RejectedPermanent,
        };
        normalize(response, request.channel()).await
    }
}
pub(super) fn email_body(body: &str, html: bool, link: Option<&str>) -> String {
    match link {
        None => body.to_owned(),
        Some(url) if !html => format!("{body}\n\nUnsubscribe from all emails: {url}"),
        Some(url) => {
            let footer = format!(r#"<p><a href="{url}">Unsubscribe from all emails</a></p>"#);
            let lower = body.to_ascii_lowercase();
            let at = lower
                .rfind("</body>")
                .or_else(|| lower.rfind("</html>"))
                .unwrap_or(body.len());
            format!("{}{}{}", &body[..at], footer, &body[at..])
        }
    }
}

impl SendPolicyStore for ConfiguredProviders {
    fn unsubscribe<'a>(&'a self, token: &'a str) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async move {
            match &self.workspace_store {
                Some(store) => store.unsubscribe(token).await,
                None => Ok(false),
            }
        })
    }
    fn email_unsubscribed<'a>(
        &'a self,
        tenant: &'a TenantId,
        recipient: &'a str,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async move {
            match &self.workspace_store {
                Some(store) => store.email_unsubscribed(tenant.as_str(), recipient).await,
                None => Ok(false),
            }
        })
    }

    fn sender_is_enabled<'a>(
        &'a self,
        tenant: &'a TenantId,
        sender: &'a str,
        channel: Channel,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async move {
            if !self.channels.enabled(channel) {
                return Ok(false);
            }
            Ok(self
                .read_configuration()
                .await?
                .sender(tenant.as_str(), sender, channel)
                .is_some())
        })
    }
    fn promotional_permission<'a>(
        &'a self,
        tenant: &'a TenantId,
        recipient: &'a str,
    ) -> PortFuture<'a, Result<PromotionalPermission, StorageError>> {
        Box::pin(async move {
            Ok(self.read_configuration().await?.permission(
                tenant.as_str(),
                Channel::Email,
                recipient,
                true,
            ))
        })
    }
    fn submission_is_allowed<'a>(
        &'a self,
        tenant: &'a TenantId,
        request: &'a SendRequest,
    ) -> PortFuture<'a, Result<bool, StorageError>> {
        Box::pin(async move {
            if !self.channels.enabled(request.channel()) {
                return Ok(false);
            }
            let config = self.read_configuration().await?;
            Ok(config.allows(tenant.as_str(), request, self.unsubscribe_origin.is_some()))
        })
    }
}
impl ChannelGateway for ConfiguredProviders {
    fn submit<'a>(
        &'a self,
        attempt: &'a DeliveryAttempt,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, SubmissionOutcome> {
        Box::pin(self.send(attempt, submission))
    }
}
async fn normalize(
    response: Result<Response, reqwest::Error>,
    channel: Channel,
) -> SubmissionOutcome {
    let Ok(response) = response else {
        return SubmissionOutcome::AcceptanceUnknown;
    };
    let status = response.status();
    if status.as_u16() == 429 {
        return SubmissionOutcome::RejectedRetryable;
    }
    // Timeouts and server errors can occur after acceptance.
    if status.is_client_error() && status.as_u16() != 408 {
        return SubmissionOutcome::RejectedPermanent;
    }
    if !status.is_success() {
        return SubmissionOutcome::AcceptanceUnknown;
    }
    let id = match channel {
        Channel::Email if status.as_u16() == 202 => response
            .headers()
            .get("x-message-id")
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned),
        Channel::Whatsapp => {
            let body = response.json::<Value>().await.ok();
            body.filter(|v| matches!(v["status"].as_str(), Some("submitted" | "success")))
                .and_then(|v| v["messageId"].as_str().map(str::to_owned))
        }
        Channel::Sms if status.as_u16() == 201 => response
            .json::<Value>()
            .await
            .ok()
            .and_then(|v| v["sid"].as_str().map(str::to_owned)),
        _ => None,
    };
    match id.filter(|id| !id.trim().is_empty()) {
        Some(provider_message_id) => SubmissionOutcome::Accepted {
            provider_message_id,
        },
        None => SubmissionOutcome::AcceptanceUnknown,
    }
}

#[cfg(test)]
mod unsubscribe_tests {
    use super::email_body;

    #[test]
    fn footer_is_inside_html_and_preserves_plain_text() {
        let url = "https://mail.example.org/v1/unsubscribe/example";
        assert_eq!(
            email_body("<HTML><BODY>Hello</BODY></HTML>", true, Some(url)),
            format!(
                r#"<HTML><BODY>Hello<p><a href="{url}">Unsubscribe from all emails</a></p></BODY></HTML>"#
            )
        );
        assert_eq!(
            email_body("Hello", false, Some(url)),
            format!("Hello\n\nUnsubscribe from all emails: {url}")
        );
        assert_eq!(email_body("Hello", false, None), "Hello");
    }
}
