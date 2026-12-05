# Relay360 agent guide

## Project scope

Relay360 is a Rust messaging platform for transactional email, promotional email, WhatsApp, and SMS. See [product scope](docs/PRODUCT.md) and [architecture](docs/architecture.md) for the planned system. Check the implementation before describing a capability as available. The API currently accepts and reads queued messages using process-local storage. PostgreSQL persistence, background delivery, provider integrations, and the Rust SDK are planned.

## Workspace boundaries

| Location | Responsibility |
| --- | --- |
| `apps/api` | Axum routes, HTTP request and response handling, and process entry point. |
| `packages/core` | Provider-independent message types, delivery rules, ports, and the OpenAPI contract at `openapi/v1.yaml`. |
| `packages/application` | Tenant-scoped submission and status use cases, policy checks, and idempotency. |
| `packages/adapters` | Startup composition, configuration, and API key authentication. |
| `packages/storage` | Implementations of core persistence ports. The current implementation is in-memory. |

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
