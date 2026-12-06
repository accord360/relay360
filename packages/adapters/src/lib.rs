//! Incoming and outgoing adapters, assembled by the shared bootstrap.
mod bootstrap;
pub mod incoming;
pub mod outgoing;
pub use bootstrap::{LocalApi, local_application, local_application_with_channels};
pub use incoming::auth::ApiKeys;
