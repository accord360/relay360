# Relay360

Relay360 is an internal email service for our own applications, including Agent360 and Op360. Owned Postfix/SMTP is the normal delivery path. Existing SMS and WhatsApp integrations are retained as independent opt-in capabilities, disabled by default.

## Messaging paths

| Message type | Example use cases |
| --- | --- |
| Transactional email | Password resets, receipts, and account notifications |
| Promotional email | Retained legacy mapping; SMTP path currently supports transactional text/HTML |
| WhatsApp (off by default) | Existing approved-template integration, only after explicit opt-in |
| SMS (off by default) | Existing Twilio integration, only after explicit opt-in |

## Project status

The Axum API supports tenant-scoped message submission and status lookup. The `full` Docker Compose profile defaults to a durable PostgreSQL queue and safe simulated acceptance. The normal live path supports transactional text/HTML email through owned SMTP. Legacy SendGrid, Gupshup and Twilio mappings remain explicit policy options, with independent default-off gates for phone channels. Default local mode remains an in-memory queue that does not contact providers. Provider submission is fixture-tested; live recipient delivery has not been verified. Provider callbacks and automatic reconciliation are not implemented.

See [delivery setup and SDK usage](docs/DELIVERY.md), the [configuration example](docs/delivery-config.example.json), and [verification evidence and blockers](docs/DELIVERY_VERIFICATION.md).

Run `cargo test --workspace --locked` from the repository root to verify the workspace.

## Run the persistent local stack

```sh
docker compose --profile full up --build -d
```

This starts the [messaging dashboard](http://127.0.0.1:3000), API and embedded background dispatcher at `http://127.0.0.1:8080`, with PostgreSQL, its named database volume, and a local Postfix service. Profile selection starts services; delivery remains simulated unless explicitly configured. It needs no live provider credentials and defaults to simulated acceptance, never recipient delivery. The local-only default API key is `relay360-local-development-key` unless overridden. Use `docker compose --profile full down` to keep state. See [Compose setup, policy imports and persistence](docs/COMPOSE.md). For real SMTP to a local mailbox, choose the restricted local SMTP settings in root `.env` and run `docker compose --profile smtp up --build -d --wait`; see [SMTP setup](docs/SMTP.md).

See [dashboard setup and shared UI dependency](apps/web/README.md) for composition, lookup and memory-only API-key access.

## Run the ephemeral local API

```sh
export RELAY360_API_KEY="$(openssl rand -hex 32)"
cargo run --locked -p relay360-api
```

The API listens on `127.0.0.1:8080` by default. Set `RELAY360_BIND` to use another address. Use the same API key in the environment of the shell making requests.

```sh
curl -i http://127.0.0.1:8080/v1/messages \
  -H "Authorization: Bearer $RELAY360_API_KEY" \
  -H 'Idempotency-Key: welcome-1' \
  -H 'Content-Type: application/json' \
  -d '{"channel":"email","sender_id":"local-email","to":"buyer@example.test","purpose":"transactional","subject":"Welcome","content":{"type":"text","body":"Thanks for joining."}}'
```

The response includes a `message_id`. Send an authenticated `GET /v1/messages/{messageId}` with that value to check its status. Local sender IDs are `local-email`, `local-whatsapp`, and `local-sms`. Local mode has no consent records, so promotional email submissions return `403`.

## Architecture

The workspace separates core/use cases from incoming HTTP/operator adapters and outgoing repository/provider adapters. Concrete storage and provider clients live under `packages/adapters/src/outgoing`; their ports remain in core. A standalone worker process remains planned; the current dispatcher runs inside the API.

- **API layer** in `apps/api` serves the public HTTP endpoints defined in `packages/core/openapi/v1.yaml`.
- **SDK layer** in `packages/sdk` provides `relay360-sdk`, the first public client. Rust applications use it to call the same API against their configured host.
- **Background dispatch** in `packages/runtime` runs inside the API host in delivery mode. A standalone worker and provider delivery callbacks remain planned.

- [Product design](docs/PRODUCT.md) covers supported use cases, deployment options, and release acceptance.
- [Architecture](docs/architecture.md) covers package responsibilities, the API contract, and the delivery lifecycle.

## Internal email first

Relay360 serves our own applications, including Agent360 and Op360, with owned Postfix/SMTP email as the normal path. SMS/Twilio and WhatsApp/Gupshup code remain available only through independent `RELAY360_ENABLE_SMS=true` / `RELAY360_ENABLE_WHATSAPP=true` opt-ins. Both default to false at API, dispatch and gateway boundaries; the console hides disabled workflows. Email-only startup needs no phone-provider credentials. The default simulation policy now maps only SMTP email; SendGrid mappings are legacy explicit policy choices rather than the normal path. Review [channel gates and historical work](docs/DELIVERY.md#phone-channels-default-off) before enabling anything.

Reusable transactional email templates: see [template editor and API usage](docs/EMAIL_TEMPLATES.md).

Customer sign-in, shared workspaces and domain setup: [SaaS guide](docs/SAAS.md). Customer authentication is opt-in and uses an independent Auth360 deployment.

See [standalone Auth360 email delivery](docs/AUTH360_EMAIL.md) for the independent Docker sending API, local capture and strict deployment configuration. It has no dashboard or Auth360 authentication dependency.
