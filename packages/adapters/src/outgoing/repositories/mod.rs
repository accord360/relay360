//! Concrete local persistence adapters.
mod memory;
mod postgres;
pub use memory::MemoryStore;
pub use postgres::PostgresStore;

pub mod workspaces;
