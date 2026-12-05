//! Shared process composition and API key authentication.

mod auth;
mod local;

pub use auth::ApiKeys;
pub use local::{LocalApi, local_application};
