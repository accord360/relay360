use std::error::Error;

use crate::LocalApi;
use tokio::net::TcpListener;

pub async fn run() -> Result<(), Box<dyn Error + Send + Sync>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [command] if command == "--healthcheck" => {
            let mut address: std::net::SocketAddr = std::env::var("RELAY360_BIND")
                .unwrap_or_else(|_| "127.0.0.1:8080".into())
                .parse()?;
            if address.ip().is_unspecified() {
                address.set_ip(if address.is_ipv4() {
                    std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)
                } else {
                    std::net::IpAddr::V6(std::net::Ipv6Addr::LOCALHOST)
                });
            }
            std::net::TcpStream::connect_timeout(&address, std::time::Duration::from_secs(2))?;
            if let Ok(url) = std::env::var("RELAY360_DATABASE_URL") {
                crate::outgoing::repositories::PostgresStore::probe(&url).await?;
            }
            return Ok(());
        }
        [command, path] if command == "--import-policy" => {
            let database = std::env::var("RELAY360_DATABASE_URL")
                .map_err(|_| "RELAY360_DATABASE_URL is required for policy import")?;
            let store = crate::outgoing::repositories::PostgresStore::connect(&database).await?;
            crate::outgoing::providers::import_policy(&store, std::path::Path::new(path)).await?;
            eprintln!("Relay360 policy imported into the persistent database");
            return Ok(());
        }
        [] => {}
        _ => return Err("usage: relay360-api [--healthcheck | --import-policy PATH]".into()),
    }
    let config = LocalApi::from_env().await?;
    let listener = TcpListener::bind(config.listen_addr).await?;
    eprintln!(
        "Relay360 API listening on http://{} ({})",
        listener.local_addr()?,
        config.delivery_mode
    );
    let worker = config.dispatcher.map(|dispatcher| {
        tokio::spawn(async move {
            loop {
                match dispatcher.dispatch_one().await {
                    Ok(true) => continue,
                    Ok(false) => {}
                    Err(_) => eprintln!(
                        "Relay360 dispatch failed; inspect durable queue for unknown attempts"
                    ),
                }
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            }
        })
    });
    let result = axum::serve(
        listener,
        super::http::router(config.application, config.api_keys),
    )
    .with_graceful_shutdown(async {
        if let Err(error) = tokio::signal::ctrl_c().await {
            eprintln!("Failed to listen for shutdown: {error}");
        }
    })
    .await;
    if let Some(worker) = worker {
        worker.abort();
        let _ = worker.await;
    }
    result?;
    Ok(())
}
