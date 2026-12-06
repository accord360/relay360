# Relay360 agent guide

## Project scope

Relay360 primarily provides internal SMTP email for owned applications including Agent360 and Op360. SMS/Twilio and WhatsApp/Gupshup integrations are retained behind independent default-off operator flags. See [product scope](docs/PRODUCT.md) and [architecture](docs/architecture.md) for the planned system. Check the implementation before describing a capability as available. Optional customer SaaS workspaces use a dedicated Auth360 Customer Identity deployment and hosted sign-in, with backend issuer/subject membership, roles, branding, domain ownership and revocable tenant API keys; see docs/SAAS.md for configuration and limits. The API supports queue-only process-local storage and opt-in durable PostgreSQL delivery with an in-process dispatcher, SendGrid email, opt-in SMTP transactional text/HTML email, Gupshup WhatsApp Business templates, Twilio SMS, and the Rust SDK. Full Compose defaults to persistent PostgreSQL and simulated acceptance; see docs/COMPOSE.md and docs/DELIVERY.md for setup and limits. A separate worker, delivery callbacks and automatic reconciliation remain planned.

## Workspace boundaries

| Location | Responsibility |
| --- | --- |
| `apps/api` | Thin executable and router re-export; integration tests retain the public entrypoint. |
| `apps/web` | Public home and authenticated /dashboard routes, TanStack React message composition/lookup, session-authorized workspace templates, explicit browser-local drafts, sending-only caller keys and restricted same-origin proxy. Shared controls/theme come from the actual `@accord360/ui` package, not copied Auth360 code. |
| `packages/core` | Domain types, delivery rules, repository/provider ports and OpenAPI at `openapi/v1.yaml`. |
| `packages/application` | Tenant-scoped submission/status use cases, policy and idempotency; independent of concrete adapters. |
| `packages/runtime` | Conservative dispatch lifecycle and policy rechecks via core ports. |
| `packages/adapters/src/incoming` | HTTP handlers, inbound authentication and existing launcher/operator command handling. |
| `packages/adapters/src/outgoing` | Concrete PostgreSQL and deliberate in-memory repositories, database connections, provider clients and simulation. |
| `packages/adapters/src/bootstrap.rs` | Shared configuration and composition of incoming/outgoing adapters. |
| `packages/sdk` | Typed Rust HTTP client using the public API and shared wire types. |

Keep server transport and provider details out of the core. Keep reusable packages independent of `apps/`. Update the OpenAPI contract and HTTP tests when changing client-visible behavior. Document configuration defaults in `.env.example` and keep local credentials in the ignored `.env`.

## OpenSpec workflow

OpenSpec uses the `spec-driven` schema and the project constraints in [openspec/config.yaml](openspec/config.yaml). Use a named change for feature work and changes to public or delivery behavior. Accepted capability specs live under `openspec/specs/`. Active changes live under `openspec/changes/`, and completed changes go under `openspec/changes/archive/`.

1. Create a change with `openspec new change <change-name>` and inspect it with `openspec status --change <change-name>`.
2. Use `openspec instructions <artifact> --change <change-name>` to draft the proposal, design, spec changes, and tasks in the order shown by status.
3. Implement the tasks and record verification results. Run `openspec validate <change-name> --strict` before syncing accepted specs and archiving the completed change.

Run `openspec list --json` to inspect active changes, `openspec list --specs --json` to inspect accepted specs, and `openspec validate --all --strict --no-interactive` to validate available artifacts.

## Verification

Run these checks from the repository root after Rust changes.

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
```

Keep `Cargo.lock` in sync with dependency changes. OpenSpec checks validate change artifacts and complement the build and test checks.

## Independent identity email delivery

`infra/sending/compose.yml` runs only the durable sending API/dispatcher and PostgreSQL. The explicit local overlay adds capture SMTP; deployment requires private file secrets and authenticated TLS SMTP with an operator-verified exact sender. Keep service-key authentication independent of Auth360/OIDC/dashboard. See docs/AUTH360_EMAIL.md for acceptance/retry semantics and isolated verification; never turn acceptance into an inbox-delivery claim or silently retry unknown provider outcomes.
