> Current deployment defaults to SMTP email policy and independent default-off SMS/WhatsApp gates. API admission, runtime policy and the gateway enforce these gates. An additive PostgreSQL phone authorization marker holds pre-upgrade phone jobs for review; see DELIVERY.md. Existing multi-channel architecture remains available only with explicit operator opt-in.

# Relay360 architecture

Relay360 separates domain and use cases from incoming and outgoing adapters. The API host and Rust SDK use the public contract at `packages/core/openapi/v1.yaml`. The current single-host stack is an API process with an embedded dispatcher and PostgreSQL; provider callbacks, a separate worker process and automatic reconciliation remain planned.

## Current workspace

```text
apps/api/                         thin executable and router compatibility re-export
apps/web/                         TanStack React dashboard and restricted same-origin proxy
packages/core/                    domain types, delivery rules, ports and OpenAPI
packages/application/             submission, status and send-policy use cases
packages/runtime/                 conservative dispatch lifecycle
packages/adapters/
  src/bootstrap.rs                environment/configuration and composition
  src/incoming/
    http.rs, http/error.rs        HTTP routes, request/response and errors
    auth.rs                       inbound API-key authentication
    cli.rs                        launcher, health check and policy import handlers
  src/outgoing/
    repositories/memory.rs        deliberate process-local development/test store
    repositories/postgres.rs        PostgreSQL connections, messages, queue and settings
    providers.rs                  SendGrid, Gupshup, Twilio and simulation adapters
packages/sdk/                     typed async Rust HTTP client
```

There is no separate storage or providers crate. Concrete implementations belong to outgoing adapters. The core owns `MessageStore`, `DispatchStore`, `SettingsStore`, `SendPolicyStore` and `ChannelGateway` ports with domain types. Application depends on core; runtime depends on application and core; adapters compose these with their concrete implementations. Core, use cases and SDK never import adapters or apps. `apps/api` depends on adapters for production handling, retains `relay360_api::router`, and keeps integration tests at the existing entrypoint.

## API and SDK

`POST /v1/messages` authenticates a tenant, validates a channel-specific request, checks sender and recipient policy, and atomically queues a message with its idempotency receipt. It returns the unchanged `202` response with a message ID and queued status. Replaying the same tenant/key/normalized request returns the original receipt; a different request conflicts. `GET /v1/messages/{messageId}` reads only the authenticated tenant's message.

The SDK exposes `client.messages().send(request, idempotency_key)` and `.get(message_id)` over these same endpoints. Provider credentials remain server-side. The SDK does not automatically retry ambiguous sends.

## Storage and configuration

Full Compose starts PostgreSQL 17 as service `db` and health-gates API startup on `pg_isready`. The named `relay360-postgres-data` volume mounts at `/var/lib/postgresql/data`. The API and embedded worker use `RELAY360_DATABASE_URL` through the async outgoing PostgreSQL adapter. Startup runs the idempotent SQL migration in `outgoing/repositories/migrations` under a PostgreSQL advisory transaction lock. The API image runs as UID 65532 and does not store database files itself.

`messages` stores tenant identity, payload, original acceptance/idempotency key, pending/claimed job, public status and provider ID in one transactional record. `settings` stores the local host's tenant/API-key fingerprint (`api_identity`) and sender/template/consent/suppression configuration (`delivery_policy`). The supplied API secret must match the persisted identity; plaintext API and provider secrets are not stored in settings.

Policy seeds from `RELAY360_DELIVERY_CONFIG` only when absent. Subsequent starts use the database, even if the seed changes or is removed. `--import-policy PATH` validates and atomically replaces the persisted policy. Gates reload it from PostgreSQL at acceptance and dispatch. File-backed provider constructors remain available for deliberate fixture/custom-host use. See [the complete persistence audit](COMPOSE.md#persistence-audit).

## Dispatch and truthful outcomes

The serial dispatcher runs inside the API process. It transactionally claims a job and records `delivery_unknown` before network I/O, checks policy again, then calls the configured gateway. A policy infrastructure error before a call safely releases the job; policy rejection suppresses it. Provider acceptance records `submitted` and the provider ID; definite rejection records `failed`. Ambiguous results or cancelled attempts remain unknown and are never automatically resent.

Full defaults to simulation, which exercises configured policy and queue dispatch without resolving provider credentials or making external HTTP calls. Simulated IDs start with `simulated_`; status is `submitted`, not `delivered`. Its demo policy is marked simulation-only and cannot be used by live gateways, including after policy import.

Live mode uses SendGrid Mail Send, Gupshup approved WhatsApp Business templates and Twilio SMS. Promotional email requires consent and ASM unsubscribe configuration. All WhatsApp templates require opt-in; marketing additionally requires promotional permission. Utility, authentication and marketing use configured approved categories and explicit parameter ordering. Provider callbacks are not implemented, so recipient delivery is not established by either live submission or simulation.

## Deployment boundaries and future work

The `full` profile runs the entire current stack; `dev` and native execution with no database/config variables deliberately retain the ephemeral queue-only workflow. There is no signup or usage UI. The serial embedded worker uses async PostgreSQL operations; a separately deployed worker and connection pool can be added through the existing ports. Future verified callbacks/reconciliation must correlate by tenant/integration/attempt, deduplicate events and avoid unsafe retries. See [Compose operation](COMPOSE.md) and [provider/SDK setup](DELIVERY.md).

The removed SQLite prototype has no retained backend or automatic data migration. Existing local SQLite files are untouched. `RELAY360_DATABASE` paths now produce a startup error explaining the new URL setting. See the preservation instructions in [Compose operation](COMPOSE.md).

## Browser console

The full profile also serves `apps/web`: React, TanStack Router/Query and the actual shadcn-based `@accord360/ui` distribution artifact. Shared UI/theme source remains in the sibling Accord360 UI project; Relay360 pins published @accord360/ui 0.5.0 from GitHub Packages with its registry URL and integrity in the lockfile; private npm authentication is confined to installs and ephemeral BuildKit secrets. The proxy permits only existing message POST/GET routes and forwards the caller’s tab-memory bearer key. It has no server API key, provider credential or database connection. The UI introduces no accounts/history/usage API and does not change runtime responsibilities.

## Customer identity and workspace authority

Optional customer SaaS mode uses Auth360 Customer Identity with a distinct Relay360 OIDC client. The common hosted login origin is selected as https://auth.accord360cloud.com; the full production issuer/directory is separately confirmed and remains unconfigured here. Local tests retain their dedicated installation. See [shared identity preparation](SHARED_IDENTITY.md). Auth360 owns credentials, verification, recovery and mail rendering. Its new Relay360 transport submits through a scoped key to the independent Docker sending API/dispatcher/database, whose authentication and SMTP delivery require neither Auth360 nor the SaaS dashboard. Existing explicit direct SMTP remains compatible; Relay360 owns issuer/subject mappings, workspace membership, roles, branding, DNS evidence and programmatic keys. The Node dashboard host performs the bound PKCE code flow, validates signed identity claims, keeps opaque process-local sessions and validates upstream authority online. A private gateway credential asserts verified identity to Rust. The backend derives tenant scope from current durable membership for every dashboard request. Browser-supplied identity and tenant headers grant no authority.

Migration 4 adds relational workspace users, workspaces, memberships, hashed invitations, hashed API keys and domain challenges. PostgreSQL workspace locks serialize membership/settings changes across API processes. Core owns role and branding policy; outgoing repositories own atomic durable authority. Tenant-scoped messaging/templates reuse the existing application use cases after authorization. Provider configuration remains operator-owned. Live email gates additionally check the workspace default sender and time-bounded domain proof at acceptance and dispatch.

The authoritative DNS lookup runs only on the trusted dashboard host, which supplies challenge-bound proof over the private gateway channel. Public clients cannot submit verification evidence. The dedicated identity Compose project has no Relay360 service dependency. See [SaaS operations](SAAS.md) for deployment boundaries, transport trust, session limits and local-only setup.

The sending-only production Compose and local capture overlay are documented in [Auth360 email delivery](AUTH360_EMAIL.md). The same transactional API path is exercised in both; queue acceptance and SMTP submission do not establish inbox delivery.
