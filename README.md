# Relay360

Relay360 is a developer-focused messaging platform being built to give applications one API for sending transactional email, promotional email, WhatsApp messages, and SMS. Its scope covers messaging use cases served by platforms like SendGrid, Gupshup, and Twilio.

## Planned messaging APIs

| Message type | Example use cases |
| --- | --- |
| Transactional email | Password resets, receipts, and account notifications |
| Promotional email | Newsletters, product announcements, and marketing campaigns |
| WhatsApp | Order updates, appointment reminders, and customer notifications |
| SMS | One-time passcodes, delivery alerts, and reminders sent to mobile phone numbers |

## Project status

The Axum API runs locally and supports tenant-scoped message submission and status lookup. Local mode uses in-memory storage, so queued messages are cleared on restart and remain queued until a worker is added. The SDK, persistent storage, and provider delivery are planned.

Run `cargo test --workspace --locked` from the repository root to verify the workspace.

## Run the local API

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

The planned workspace follows Agent360’s split between runnable apps and reusable packages.

- **API layer** in `apps/api` serves the public HTTP endpoints defined in `packages/core/openapi/v1.yaml`.
- **SDK layer** in `packages/sdk` provides `relay360-sdk`, the first public client. Rust applications use it to call the same API in self-hosted and managed deployments.
- **Background worker** in `apps/worker` dispatches queued messages and applies delivery updates.

- [Product design](docs/PRODUCT.md) covers supported use cases, deployment options, and release acceptance.
- [Architecture](docs/architecture.md) covers package responsibilities, the API contract, and the delivery lifecycle.
