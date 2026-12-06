//! Provider-independent messaging contracts and lifecycle rules.

pub mod delivery;
pub mod message;
pub mod ports;

/// The versioned public HTTP contract shared by the API and SDK.
pub const OPENAPI_V1: &str = include_str!("../openapi/v1.yaml");

pub mod templates;
pub mod workspaces;
