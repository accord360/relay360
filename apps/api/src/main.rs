use std::error::Error;

use relay360_adapters::LocalApi;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error + Send + Sync>> {
    let config = LocalApi::from_env()?;
    let listener = TcpListener::bind(config.listen_addr).await?;
    eprintln!(
        "Relay360 API listening on http://{} with in-memory storage",
        listener.local_addr()?
    );
    axum::serve(
        listener,
        relay360_api::router(config.application, config.api_keys),
    )
    .with_graceful_shutdown(async {
        if let Err(error) = tokio::signal::ctrl_c().await {
            eprintln!("Failed to listen for shutdown: {error}");
        }
    })
    .await?;
    Ok(())
}
