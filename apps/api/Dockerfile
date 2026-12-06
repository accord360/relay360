FROM rust:1.98.1-bookworm AS build
WORKDIR /workspace

COPY Cargo.toml Cargo.lock ./
COPY apps/api/ ./apps/api/
COPY packages/ ./packages/

RUN cargo build --locked --release -p relay360-api --bin relay360-api

FROM debian:bookworm-slim AS runtime-base
RUN mkdir -p /etc/relay360
COPY --from=build /workspace/target/release/relay360-api /usr/local/bin/relay360-api

ENV RELAY360_BIND=0.0.0.0:8080
EXPOSE 8080
USER 65532:65532
STOPSIGNAL SIGINT
ENTRYPOINT ["/usr/local/bin/relay360-api"]

# Explicit sending-only target; the normal API image remains the default final target.
FROM runtime-base AS sending
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY infra/sending/entrypoint.py /usr/local/lib/relay360-sending.py
ENTRYPOINT ["python3", "/usr/local/lib/relay360-sending.py"]

FROM runtime-base AS runtime
