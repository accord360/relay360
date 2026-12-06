# Persistent local stack

## Start full

```sh
docker compose --profile full up --build -d
docker compose --profile full ps
```

`full` starts PostgreSQL 17 (`db`), the API (`api`) and its embedded background dispatcher, plus the messaging dashboard (`web`) and owned Postfix server (`smtp`). API startup waits for PostgreSQL and Postfix health. The SMTP server is idle while the API uses Simulation; starting a service does not change delivery mode. Its own health check verifies the listener and database connection. There is no signup UI or separate worker process in the current implementation.

The dashboard is available at `http://127.0.0.1:3000` and the API at `http://127.0.0.1:8080`. The dashboard connects with a caller-supplied API key held in tab memory; the web container receives no API/provider secret. See [dashboard operation](../apps/web/README.md). The full profile uses PostgreSQL by default, never an in-memory store or SQLite. PostgreSQL files live on the project-scoped `relay360-postgres-data` named volume. The normal profile does not publish the database port. The API runs as UID 65532.

Without a `.env`, local-only defaults are API key `relay360-local-development-key`, tenant `local`, and database password `relay360-local-db-password`. Set `RELAY360_API_KEY` and `RELAY360_POSTGRES_PASSWORD` before first startup if you want different values. Use URL-safe characters (generated hex is suitable) for the database password because Compose embeds it in the connection URL. Retain the original secrets when reusing the volume; editing PostgreSQL initialization environment variables does not change an already initialized database's role password. These are local development defaults, not production deployment settings.

## Safe default send

Root `.env` is the shared environment source for both full and smtp; `.env.example` documents safe defaults and local SMTP overrides. Full defaults to `RELAY360_DELIVERY_MODE=simulate`. Its policy seeds from `config/simulation.json`; no live provider credentials are required. Simulated dispatch runs the same message, idempotency, sender, consent, template and queue gates, then records a `simulated_...` provider ID and `submitted` status without external provider HTTP requests. It never asserts recipient delivery. The demo's approvals and permissions are fixture metadata, not actual sender verification or recipient consent. `simulation_only: true` prevents use by live gateways, even if imported while a live process is running.

```sh
curl http://127.0.0.1:8080/v1/messages \
  -H 'Authorization: Bearer relay360-local-development-key' \
  -H 'Idempotency-Key: compose-demo-1' \
  -H 'Content-Type: application/json' \
  -d '{"channel":"email","sender_id":"local-email","to":"fixture@relay360.test","purpose":"transactional","subject":"Local simulated email","content":{"type":"text","body":"Internal email fixture"}}'
```

Use your configured key if it differs. Read the returned ID at `GET /v1/messages/{messageId}`. The default fixture exposes `local-email` through SMTP policy. SMS and WhatsApp are default-off; optional sender data in existing databases is retained but requires explicit channel enablement and policy review. SMTP fixture content supports transactional text/HTML, not provider templates or promotions.

Live mode requires an explicit real policy, provider credentials and verified senders/templates/recipients as described in [delivery setup](DELIVERY.md). Setting the mode to live alone cannot turn the demo policy into live sends. No live send was performed during this work.

## Persistence audit

| State | Full profile source of truth | Memory use |
| --- | --- | --- |
| Accepted payload, tenant/message ID and original receipt | PostgreSQL `messages` | Request-local domain objects |
| Idempotency | Unique `(tenant, idem)` in `messages`; receipt derived from immutable ID and queued acceptance | No process-local idempotency cache in full |
| Pending jobs and claimed attempts | `messages.claimed`, sequence ordering and status; claim committed before provider I/O | One in-flight job in the serial dispatcher |
| Public status and provider ID | `messages.status`, `messages.provider_id` | Request-local reads |
| Host tenant and API-key fingerprint | PostgreSQL `settings.api_identity` | Authentication cache loaded only after matching persisted identity; plaintext API key remains external |
| Sender aliases, provider references and template mappings | PostgreSQL `settings.delivery_policy` | Fresh policy objects loaded at each gate |
| Consent, marketing permission and suppression | Same persistent policy record, with explicit tenant/channel/recipient scope | No durable host policy stored only in process memory |
| Provider secret values | External environment references; intentionally not saved in policy/database | Provider call credentials |
| Schema migration version | PostgreSQL `schema_migrations` | None |
| Deliberate development/test store | Outgoing `MemoryStore`, used only by `dev`, native no-database mode and explicit tests | Entirely ephemeral by design |

Core owns all repository/provider interfaces. Concrete database connections, migrations, repositories and external clients live under `packages/adapters/src/outgoing`. Incoming HTTP/auth/operator handlers live under `packages/adapters/src/incoming`. `apps/api` is a thin executable/router re-export; no redundant standalone storage/providers crates remain. Use cases and SDK do not depend on adapters.

The first durable startup seeds the host tenant/key fingerprint and validated policy. Subsequent startups require the same identity and retain PostgreSQL policy even if the seed file changes. The shipped host currently manages one bootstrap API identity; it is not a multi-tenant signup or key-management UI. Tenant isolation remains enforced by the API/use cases/repositories.

## Policy updates

Changing the first-start seed file does not overwrite persistent policy. To record consent/suppression changes or update mappings, validate/import a complete policy explicitly:

```sh
docker compose --profile full cp delivery.json api:/tmp/delivery.json
docker compose --profile full exec -T api relay360-api --import-policy /tmp/delivery.json
```

Import validates before atomically replacing the database setting; malformed imports preserve the prior policy. The running API/dispatcher reads it on subsequent gates. Keep accepted sender/template identities mapped to the same provider account while work exists. Imported simulation-only policies remain blocked from live submission. Provider secrets must match the environment references in a real live policy.

For a new local volume, `RELAY360_BOOTSTRAP_POLICY` selects a different seed. The bind source must exist; Compose fails instead of silently creating a directory. Existing volume state wins until explicitly imported. No command here rotates an existing API identity or database password.

## Stop, recreate and preserve data

```sh
docker compose --profile full down
docker compose --profile full up -d
```

Plain `down` removes containers and network while retaining the named PostgreSQL volume. Rebuilding or recreating containers preserves state. `down --volumes` deletes the project's database; use it only when intentionally resetting disposable local data. Use PostgreSQL backup tools such as `pg_dump` for data preservation, not copies of running database files. No production migration or deletion was performed.

Messages whose provider acceptance was uncertain, including a claimed attempt interrupted by a crash, remain `delivery_unknown` and are not automatically resent. A DB-only restart causes operations to fail temporarily; closed connections reconnect on subsequent operations. Definite transient provider rejection is still terminal in this version. Verified callbacks, reconciliation and automatic recipient delivery updates are not implemented.

The PostgreSQL adapter is async and serializes transactions on a shared connection. Pooling, database TLS and a separate worker process are not included; this Compose setup is a local stack using a private Docker network. The public API/SDK contracts remain unchanged.

## Existing SQLite files

SQLite was an uncommitted prototype from the previous task, with no supported released users requiring compatibility. Its backend and dependency have been removed. **Existing local SQLite files are not deleted, opened, converted or automatically imported.** Legacy `RELAY360_DATABASE` paths fail startup with guidance to use `RELAY360_DATABASE_URL`. Keep any old files backed up if they contain data you need; migrating those records is a separate explicit task, particularly for uncertain delivery claims and idempotency receipts. The isolated prototype validation volume created during this task was disposable and was removed by its own test cleanup; no user volume was deleted.

## Deliberate ephemeral workflow

```sh
docker compose --profile dev up --build -d
```

This runs only `api-dev` at `http://127.0.0.1:8081` by default, with the original in-memory queue-only behavior. It has no background delivery and loses messages/keys/receipts/status on restart. Native execution with no database URL or delivery config retains this mode. Full and dev may run together on different ports. `RELAY360_PORT` and `RELAY360_DEV_PORT` control the loopback host ports.

## Verification

Run the reproducible isolated check:

```sh
python3 scripts/verify_compose.py
```

It creates a new Compose project and temporary loopback-only database port, builds/starts full, runs the complete Rust suite with all PostgreSQL tests enabled against per-test schemas, and checks transactional text/HTML email plus default phone rejection, authentication, database/volume ownership, persisted policy and key fingerprints, rejected identity changes, DB-only reconnection, and full API/DB container recreation. It checks the original receipt/status, conflict behavior, retained suppression and unchanged message/provider counts. It then removes only that test project's containers/network/PostgreSQL volume. `--skip-build` requires a matching already-built project image; `--skip-rust-tests` runs only the container smoke checks.

PostgreSQL integration tests are explicitly ignored in a plain offline `cargo test` when no disposable database is available. To run them separately, set `RELAY360_TEST_DATABASE_URL` to a **disposable PostgreSQL database** and run `cargo test --workspace --locked -- --include-ignored`. Tests create unique schemas; use a disposable database rather than a production database. See [verification evidence](DELIVERY_VERIFICATION.md) for actual results.

Dashboard integration is additionally checked with `python3 scripts/verify_dashboard.py`, which builds/launches all four services in an isolated simulated project, drives actual browser-to-proxy-to-API sends and lookups, checks PostgreSQL outcomes, and cleans up only that project. The original `verify_compose.py` focuses on API/database recovery and does not launch the web service explicitly.

## Local self-hosted SMTP

For real SMTP delivery restricted to a local Postfix mailbox, select local SMTP in root `.env` as described in [SMTP setup](SMTP.md), then run `docker compose --profile smtp up --build -d --wait`. Both `full` and `smtp` include Postfix and use the same API/dashboard services. Profiles select services, not delivery mode: full retains its Simulation default; root delivery settings explicitly select Local SMTP. Both profiles use the root API key. Use a new project for a different saved policy without resetting existing data.

## Cargo index timeouts during Docker build

A zero-byte timeout fetching `https://index.crates.io/we/b-/web-sys` occurs before Rust compilation. On 2026-12-05, the same official sparse-index path intermittently stalled over IPv4 from both the host and Docker after TLS connected. Host IPv6, index configuration and crate downloads worked; Docker had no usable IPv6 route. HTTP/1.1 also stalled on repeated checks, so disabling multiplexing was not a demonstrated fix. No explicit host/container/daemon proxy was configured. A cache-bypassing request succeeded, consistent with an upstream IPv4 route/cache problem; the exact upstream component was not established.

The official endpoint recovered during diagnosis. A main-file API build with `--no-cache` then fetched dependencies and compiled release successfully using the unchanged Dockerfile. The classic builder completed the image; the missing Buildx warning was not the cause. No registry mirror, dependency change, TLS bypass, timeout tuning or system networking change was needed. Retry `docker compose --profile full up --build -d --wait` after connectivity recovers. If the problem recurs, compare the exact official index entry from the host and the official Rust builder image before changing project configuration. Deleting volumes does not repair registry connectivity.

Fresh-build log from this verification: `/private/tmp/relay360-fresh-build.log` (local diagnostic artifact). The isolated full-profile verification uses project `relay360-build-check` and ports 8085/3005; it does not change pre-existing projects.

Root environment follow-up: both profiles now use only the repository-root `.env`. The SMTP-specific environment source was removed. Existing root assignments were preserved and missing settings merged with safe local defaults. The user-started main stack on ports 8080/3000 subsequently passed authenticated read-only API and dashboard-proxy lookups using the root key; invalid credentials returned 401. No key values were displayed. All 16 containers from this chat’s four isolated projects were removed, preserving every volume/image and leaving the user’s main stack and unrelated services untouched.

## Default-off phone integrations

Both profiles run the same internal email stack. Root `RELAY360_ENABLE_SMS` and `RELAY360_ENABLE_WHATSAPP` default false and are passed to API and console. The default SMTP-only simulation policy permits transactional text/HTML email; phone controls are hidden and direct phone submissions return 403. Default smoke checks exercise email plus default phone rejection. Existing explicit multi-channel fixture tests retain provider coverage with opt-in enabled. Migration 2 holds historical phone jobs and does not block email or delete data; see [delivery gates](DELIVERY.md#phone-channels-default-off).

## Customer sign-in dashboard

The public home page is `/`; dashboard pages under `/dashboard` require a customer session. To run the dedicated local Auth360 identity stack and enable it on `http://localhost:3000`, use `python3 scripts/start_local_saas.py --origin http://localhost:3000`. This preserves Relay360 data volumes and reloads only API/web after identity is ready. See [customer setup](SAAS.md) for private state, captured verification mail, role-based templates without sending keys, route behavior and verification. The default stack without identity configuration serves the home page only.

See [standalone Auth360 email delivery](AUTH360_EMAIL.md) for the independent Docker sending API, local capture and strict deployment configuration. It has no dashboard or Auth360 authentication dependency.
