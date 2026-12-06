//! Async client for Relay360 internal messaging. SMTP email is the normal path.
//! Phone request types remain for explicit operator opt-in; disabled channels return 403.
//! Sends are never automatically retried.
use relay360_core::message::{IdempotencyKey, TenantId, ValidatedSubmission};
pub use relay360_core::templates::{EmailTemplate, RenderedEmail, TemplateFormat, TemplatePreview};
pub use relay360_core::{
    delivery::DeliveryStatus,
    message::{
        ApiError, ApiErrorCode, Channel, EmailContent, EmailPurpose, MessageStatus, SendAccepted,
        SendRequest,
    },
};
use reqwest::{StatusCode, Url, redirect::Policy};
use std::{error::Error as StdError, fmt, time::Duration};

pub struct Client {
    http: reqwest::Client,
    base: Url,
    key: reqwest::header::HeaderValue,
}
pub struct Messages<'a>(&'a Client);
#[derive(Debug)]
pub enum Error {
    Configuration(&'static str),
    InvalidRequest(String),
    Transport(reqwest::Error),
    Api { status: StatusCode, error: ApiError },
    UnexpectedResponse(StatusCode),
}
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Configuration(m) => f.write_str(m),
            Self::InvalidRequest(m) => f.write_str(m),
            Self::Transport(_) => {
                f.write_str("Relay360 HTTP request failed; acceptance may be uncertain")
            }
            Self::Api { status, error } => write!(f, "Relay360 {status}: {}", error.message),
            Self::UnexpectedResponse(status) => write!(f, "unexpected Relay360 response: {status}"),
        }
    }
}
impl StdError for Error {}
impl Client {
    pub fn new(base: &str, api_key: &str) -> Result<Self, Error> {
        let mut base = Url::parse(base).map_err(|_| Error::Configuration("invalid base URL"))?;
        if !matches!(base.scheme(), "http" | "https")
            || base.host_str().is_none()
            || !base.username().is_empty()
            || base.password().is_some()
            || base.query().is_some()
            || base.fragment().is_some()
        {
            return Err(Error::Configuration(
                "base URL must be HTTP(S), without credentials, query or fragment",
            ));
        }
        if !base.path().ends_with('/') {
            base.set_path(&format!("{}/", base.path()));
        }
        if api_key.trim().is_empty() {
            return Err(Error::Configuration("API key is required"));
        }
        let mut key = reqwest::header::HeaderValue::from_str(&format!("Bearer {api_key}"))
            .map_err(|_| Error::Configuration("invalid API key"))?;
        key.set_sensitive(true);
        let http = reqwest::Client::builder()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(Error::Transport)?;
        Ok(Self { http, base, key })
    }
    pub fn messages(&self) -> Messages<'_> {
        Messages(self)
    }
}
impl Messages<'_> {
    pub async fn send(
        &self,
        request: SendRequest,
        idempotency_key: &str,
    ) -> Result<SendAccepted, Error> {
        IdempotencyKey::new(idempotency_key).map_err(|e| Error::InvalidRequest(e.to_string()))?;
        ValidatedSubmission::try_from(request.clone())
            .map_err(|e| Error::InvalidRequest(e.to_string()))?;
        let url = self
            .0
            .base
            .join("v1/messages")
            .map_err(|_| Error::Configuration("invalid base URL"))?;
        let response = self
            .0
            .http
            .post(url)
            .header("Authorization", self.0.key.clone())
            .header("Idempotency-Key", idempotency_key)
            .json(&request)
            .send()
            .await
            .map_err(Error::Transport)?;
        decode(response, StatusCode::ACCEPTED).await
    }
    pub async fn get(&self, message_id: &str) -> Result<MessageStatus, Error> {
        TenantId::new(message_id).map_err(|e| Error::InvalidRequest(e.to_string()))?;
        let url = self
            .0
            .base
            .join(&format!("v1/messages/{message_id}"))
            .map_err(|_| Error::Configuration("invalid base URL"))?;
        let response = self
            .0
            .http
            .get(url)
            .header("Authorization", self.0.key.clone())
            .send()
            .await
            .map_err(Error::Transport)?;
        decode(response, StatusCode::OK).await
    }
}
async fn decode<T: serde::de::DeserializeOwned>(
    response: reqwest::Response,
    expected: StatusCode,
) -> Result<T, Error> {
    let status = response.status();
    if status == expected {
        response.json().await.map_err(Error::Transport)
    } else {
        match response.json::<ApiError>().await {
            Ok(error) => Err(Error::Api { status, error }),
            Err(_) => Err(Error::UnexpectedResponse(status)),
        }
    }
}
