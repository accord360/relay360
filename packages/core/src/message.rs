use std::{collections::BTreeMap, fmt, sync::LazyLock};

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::delivery::{DeliveryStatus, StatusUpdate};

static REFERENCE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$").unwrap());
static PHONE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\+[1-9][0-9]{1,14}$").unwrap());
static EMAIL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[^@\s]+@[^@\s]+\.[^@\s]+$").unwrap());
static IDEMPOTENCY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[!-~]{1,128}$").unwrap());

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Channel {
    Email,
    Whatsapp,
    Sms,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EmailPurpose {
    Transactional,
    Promotional,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum EmailContent {
    Text {
        body: String,
    },
    Html {
        body: String,
    },
    SavedTemplate {
        name: String,
        #[serde(default)]
        values: BTreeMap<String, String>,
    },
    Template {
        template_id: String,
        #[serde(default)]
        parameters: BTreeMap<String, String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "channel", rename_all = "snake_case", deny_unknown_fields)]
pub enum SendRequest {
    Email {
        sender_id: String,
        to: String,
        purpose: EmailPurpose,
        #[serde(default)]
        subject: String,
        content: EmailContent,
    },
    Whatsapp {
        sender_id: String,
        to: String,
        template_id: String,
        #[serde(default)]
        parameters: BTreeMap<String, String>,
    },
    Sms {
        sender_id: String,
        to: String,
        body: String,
    },
}

impl SendRequest {
    pub fn channel(&self) -> Channel {
        match self {
            Self::Email { .. } => Channel::Email,
            Self::Whatsapp { .. } => Channel::Whatsapp,
            Self::Sms { .. } => Channel::Sms,
        }
    }

    pub fn sender_id(&self) -> &str {
        match self {
            Self::Email { sender_id, .. }
            | Self::Whatsapp { sender_id, .. }
            | Self::Sms { sender_id, .. } => sender_id,
        }
    }
}

/// A payload that has passed the provider-independent validation rules.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedSubmission(SendRequest, Option<SendRequest>);

impl ValidatedSubmission {
    pub fn original_request(&self) -> &SendRequest {
        self.1.as_ref().unwrap_or(&self.0)
    }

    pub fn with_rendered(self, rendered: SendRequest) -> Result<Self, ValidationError> {
        let validated = Self::try_from(rendered)?;
        Ok(Self(validated.0, Some(self.0)))
    }

    pub fn request(&self) -> &SendRequest {
        &self.0
    }
}

impl TryFrom<SendRequest> for ValidatedSubmission {
    type Error = ValidationError;

    fn try_from(request: SendRequest) -> Result<Self, Self::Error> {
        validate_reference("sender_id", request.sender_id())?;
        match &request {
            SendRequest::Email {
                to,
                subject,
                content,
                ..
            } => {
                require(
                    to.chars().count() <= 254 && EMAIL.is_match(to),
                    "to",
                    "must be an email address of at most 254 characters",
                )?;
                require(
                    !subject.contains(['\r', '\n']),
                    "subject",
                    "must fit on one line",
                )?;
                if !matches!(content, EmailContent::SavedTemplate { .. }) {
                    validate_text("subject", subject, 998)?;
                }
                match content {
                    EmailContent::Text { body } | EmailContent::Html { body } => {
                        validate_text("content.body", body, 262_144)?;
                    }
                    EmailContent::SavedTemplate { name, values } => {
                        validate_reference("content.name", name)?;
                        require(
                            subject.is_empty(),
                            "subject",
                            "must be omitted or empty for saved templates",
                        )?;
                        require(
                            values.len() <= 64
                                && values
                                    .iter()
                                    .all(|(k, v)| k.len() <= 64 && v.len() <= 65_536),
                            "content.values",
                            "exceeds its limits",
                        )?;
                    }
                    EmailContent::Template { template_id, .. } => {
                        validate_reference("content.template_id", template_id)?;
                    }
                }
            }
            SendRequest::Whatsapp {
                to, template_id, ..
            } => {
                validate_phone(to)?;
                validate_reference("template_id", template_id)?;
            }
            SendRequest::Sms { to, body, .. } => {
                validate_phone(to)?;
                validate_text("body", body, 1_600)?;
            }
        }
        Ok(Self(request, None))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdempotencyKey(String);

impl IdempotencyKey {
    pub fn new(value: impl Into<String>) -> Result<Self, ValidationError> {
        let value = value.into();
        require(
            IDEMPOTENCY.is_match(&value),
            "Idempotency-Key",
            "must contain 1 to 128 visible ASCII characters without spaces",
        )?;
        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TenantId(String);

impl TenantId {
    pub fn new(value: impl Into<String>) -> Result<Self, ValidationError> {
        let value = value.into();
        validate_reference("tenant_id", &value)?;
        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct MessageKey {
    tenant_id: TenantId,
    message_id: String,
}

impl MessageKey {
    pub fn new(
        tenant_id: impl Into<String>,
        message_id: impl Into<String>,
    ) -> Result<Self, ValidationError> {
        Self::for_tenant(TenantId::new(tenant_id)?, message_id)
    }

    pub fn for_tenant(
        tenant_id: TenantId,
        message_id: impl Into<String>,
    ) -> Result<Self, ValidationError> {
        let message_id = message_id.into();
        validate_reference("message_id", &message_id)?;
        Ok(Self {
            tenant_id,
            message_id,
        })
    }

    pub fn tenant_id(&self) -> &str {
        self.tenant_id.as_str()
    }

    pub fn message_id(&self) -> &str {
        &self.message_id
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    key: MessageKey,
    submission: ValidatedSubmission,
    status: DeliveryStatus,
}

impl Message {
    pub fn queued(key: MessageKey, submission: ValidatedSubmission) -> Self {
        Self {
            key,
            submission,
            status: DeliveryStatus::Queued,
        }
    }

    /// Reconstitutes a stored message without replaying its delivery history.
    pub fn restore(
        key: MessageKey,
        submission: ValidatedSubmission,
        status: DeliveryStatus,
    ) -> Self {
        Self {
            key,
            submission,
            status,
        }
    }

    pub fn key(&self) -> &MessageKey {
        &self.key
    }

    pub fn submission(&self) -> &ValidatedSubmission {
        &self.submission
    }

    pub fn status(&self) -> DeliveryStatus {
        self.status
    }

    /// Applies an outcome already correlated with this message's current attempt.
    /// Returns true when the stored status needs to change.
    pub fn apply(&mut self, update: StatusUpdate) -> bool {
        let next = self.status.apply(update);
        let changed = next != self.status;
        self.status = next;
        changed
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SendAccepted {
    pub message_id: String,
    pub status: AcceptedStatus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AcceptedStatus {
    Queued,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MessageStatus {
    pub message_id: String,
    pub channel: Channel,
    pub status: DeliveryStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApiError {
    pub code: ApiErrorCode,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApiErrorCode {
    InvalidRequest,
    Unauthenticated,
    Forbidden,
    IdempotencyConflict,
    NotFound,
    Unavailable,
}

impl From<&Message> for MessageStatus {
    fn from(message: &Message) -> Self {
        Self {
            message_id: message.key.message_id.clone(),
            channel: message.submission.request().channel(),
            status: message.status,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidationError {
    pub field: &'static str,
    pub reason: &'static str,
}

impl fmt::Display for ValidationError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{} {}", self.field, self.reason)
    }
}

impl std::error::Error for ValidationError {}

pub(crate) fn validate_reference(field: &'static str, value: &str) -> Result<(), ValidationError> {
    require(
        REFERENCE.is_match(value),
        field,
        "must be a valid Relay360 reference",
    )
}

fn validate_phone(value: &str) -> Result<(), ValidationError> {
    require(PHONE.is_match(value), "to", "must be an E.164 phone number")
}

fn validate_text(
    field: &'static str,
    value: &str,
    max_chars: usize,
) -> Result<(), ValidationError> {
    require(!value.trim().is_empty(), field, "must contain text")?;
    require(
        value.chars().count() <= max_chars,
        field,
        "exceeds its character limit",
    )
}

fn require(
    condition: bool,
    field: &'static str,
    reason: &'static str,
) -> Result<(), ValidationError> {
    if condition {
        Ok(())
    } else {
        Err(ValidationError { field, reason })
    }
}
