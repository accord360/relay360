# Design

## Context
Compose was empty. The prior uncommitted delivery work used SQLite and an embedded dispatcher, with identity from environment and policy from JSON. The user explicitly requires PostgreSQL and incoming/outgoing adapter ownership.

## Goals / Non-Goals
Goals: real PostgreSQL durability, reproducible full Compose, safe simulation, correct adapter boundaries and unchanged HTTP/SDK contracts.
Non-goals: signup UI, live sends, production data migration/deletion, callbacks or a separate worker process.

## Decisions
- Keep one adapters crate with incoming HTTP/auth/operator handlers and outgoing repositories/providers/migrations. Remove standalone storage/providers crates. Core retains ports; application, runtime and SDK do not depend on concrete adapters. apps/api retains its executable/router entrypoint.
- Replace the uncommitted SQLite backend with async PostgreSQL repositories. Atomically store acceptance/receipt/job in one row; enforce tenant/idempotency uniqueness. Claim jobs with FOR UPDATE SKIP LOCKED and persist uncertainty before provider I/O. A closed connection is re-established before the next operation, without replaying provider calls.
- Store the bootstrap tenant/key fingerprint and policy in PostgreSQL through an async core settings port. Seed only when absent; reject identity mismatch; import validated policy explicitly. Credentials remain external environment values.
- Full starts PostgreSQL 17 with a named volume, pg_isready health check and health-gated API startup. API/embedded worker share its connection configuration. No SQLite compatibility backend remains; there are no supported released users of that uncommitted prototype.
- Full explicitly defaults to network-free simulated acceptance. Simulation-only policy cannot be used by live gateways. Dev/native no-database mode deliberately retains queue-only memory storage.
- Keep PostgreSQL unexposed on the host normally. The isolated verification overlay adds a random loopback test port to run integration tests in unique disposable schemas. Both API and DB containers are recreated against the same volume.

## Risks / Trade-offs
- Bootstrap settings are not a signup/key-rotation UI → retain original secrets and reject accidental identity changes.
- Shared async connection and embedded serial dispatcher are capacity limits → keep ports for future pooling/separate workers.
- Explicit volume deletion destroys state → document backups and clean up only isolated test resources.
- PostgreSQL TLS is not configured in this local adapter → use the private local Compose network; no production deployment is performed.

## Migration Plan
Create schema through idempotent outgoing SQL migrations serialized under a PostgreSQL advisory transaction lock. Existing SQLite files are untouched; legacy path settings fail clearly. No conversion, production migration or deletion is authorized. First PostgreSQL startup seeds identity/policy; later restarts preserve both. Verify under a new isolated Compose project and remove only that disposable project's resources.
