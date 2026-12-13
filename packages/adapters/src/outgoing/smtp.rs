//! Operator-owned SMTP submission. SMTP acceptance is not recipient delivery.
use super::providers::Credentials;
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, header::ContentType},
    transport::smtp::authentication::Credentials as SmtpCredentials,
};
use relay360_core::{
    delivery::{DeliveryAttempt, SubmissionOutcome},
    message::{EmailContent, EmailPurpose, SendRequest},
    ports::StorageError,
};
use serde::Deserialize;
use std::time::Duration;

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SmtpTls {
    #[default]
    Starttls,
    Implicit,
    /// Explicitly opt in only on an isolated trusted local network.
    None,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SmtpConfiguration {
    pub host: String,
    pub port: u16,
    pub from: String,
    #[serde(default)]
    pub tls: SmtpTls,
    #[serde(default)]
    pub username_env: Option<String>,
    #[serde(default)]
    pub password_env: Option<String>,
}

impl SmtpConfiguration {
    pub(super) fn validate(&self) -> Result<(), StorageError> {
        if self.host.is_empty()
            || self.host.len() > 253
            || !self
                .host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b".-:".contains(&b))
            || self.port == 0
        {
            return Err("invalid SMTP host or port".into());
        }
        // Require a bare mailbox, not display-name or header syntax.
        let address = self.from.parse::<lettre::Address>()?;
        if address.to_string() != self.from {
            return Err("SMTP from must be a bare email address".into());
        }
        match (&self.username_env, &self.password_env) {
            (None, None) => {}
            (Some(user), Some(password))
                if !user.trim().is_empty()
                    && !password.trim().is_empty()
                    && self.tls != SmtpTls::None => {}
            _ => return Err("SMTP authentication requires paired references and TLS".into()),
        }
        Ok(())
    }

    fn authentication(
        &self,
        credentials: &dyn Credentials,
    ) -> Result<Option<SmtpCredentials>, StorageError> {
        match (&self.username_env, &self.password_env) {
            (Some(user), Some(password)) => {
                let user = credentials.resolve(user).filter(|s| !s.trim().is_empty());
                let password = credentials
                    .resolve(password)
                    .filter(|s| !s.trim().is_empty());
                Ok(Some(SmtpCredentials::new(
                    user.ok_or("missing SMTP username")?,
                    password.ok_or("missing SMTP password")?,
                )))
            }
            (None, None) => Ok(None),
            _ => Err("SMTP authentication requires paired references".into()),
        }
    }

    pub(super) fn check_credentials(
        &self,
        credentials: &dyn Credentials,
    ) -> Result<(), StorageError> {
        self.authentication(credentials).map(|_| ())
    }

    pub(super) async fn send(
        &self,
        attempt: &DeliveryAttempt,
        request: &SendRequest,
        credentials: &dyn Credentials,
        link: Option<&str>,
    ) -> SubmissionOutcome {
        let SendRequest::Email {
            to,
            purpose: EmailPurpose::Transactional,
            subject,
            content,
            ..
        } = request
        else {
            return SubmissionOutcome::RejectedPermanent;
        };
        let (content_type, body) = match content {
            EmailContent::Text { body } => (ContentType::TEXT_PLAIN, body),
            EmailContent::Html { body } => (ContentType::TEXT_HTML, body),
            EmailContent::Template { .. } | EmailContent::SavedTemplate { .. } => {
                return SubmissionOutcome::RejectedPermanent;
            }
        };
        let Ok(from) = self.from.parse::<Mailbox>() else {
            return SubmissionOutcome::RejectedPermanent;
        };
        let Ok(to) = to.parse::<lettre::Address>() else {
            return SubmissionOutcome::RejectedPermanent;
        };
        // Correlate with the durable attempt without trusting SMTP reply text as an identifier.
        let message_id = format!("{}@relay360.invalid", attempt.attempt_id);
        let Ok(message) = Message::builder()
            .from(from)
            .to(Mailbox::new(None, to))
            .subject(subject)
            .message_id(Some(format!("<{message_id}>")))
            .header(content_type)
            .body(super::providers::email_body(
                body,
                matches!(content, EmailContent::Html { .. }),
                link,
            ))
        else {
            return SubmissionOutcome::RejectedPermanent;
        };
        let builder = match self.tls {
            SmtpTls::Starttls => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&self.host),
            SmtpTls::Implicit => AsyncSmtpTransport::<Tokio1Executor>::relay(&self.host),
            SmtpTls::None => Ok(AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(
                &self.host,
            )),
        };
        let Ok(mut builder) = builder else {
            return SubmissionOutcome::RejectedPermanent;
        };
        let Ok(authentication) = self.authentication(credentials) else {
            return SubmissionOutcome::RejectedPermanent;
        };
        if let Some(authentication) = authentication {
            builder = builder.credentials(authentication);
        }
        let transport = builder
            .port(self.port)
            .timeout(Some(Duration::from_secs(20)))
            .build();
        // Bound the entire exchange, including DNS/connect and all SMTP commands.
        match tokio::time::timeout(Duration::from_secs(30), transport.send(message)).await {
            Ok(Ok(_)) => SubmissionOutcome::Accepted {
                provider_message_id: message_id,
            },
            Ok(Err(error)) if error.is_permanent() => SubmissionOutcome::RejectedPermanent,
            _ => SubmissionOutcome::AcceptanceUnknown,
        }
    }
}
