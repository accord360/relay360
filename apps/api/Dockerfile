FROM rust:1.98.1-bookworm AS build
WORKDIR /workspace

COPY Cargo.toml Cargo.lock ./
COPY apps/api/ ./apps/api/
COPY packages/ ./packages/

RUN cargo build --locked --release -p relay360-api --bin relay360-api

FROM debian:bookworm-slim
RUN mkdir -p /etc/relay360
COPY --from=build /workspace/target/release/relay360-api /usr/local/bin/relay360-api

ENV RELAY360_BIND=0.0.0.0:8080
EXPOSE 8080
USER 65532:65532
STOPSIGNAL SIGINT
ENTRYPOINT ["/usr/local/bin/relay360-api"]
