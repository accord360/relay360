# Tasks

## 1. Adapter ownership
- [x] 1.1 Move HTTP/launcher input to incoming and concrete repositories/providers to outgoing, remove redundant crates, update imports/build paths and verify existing HTTP/SDK tests and dependency boundaries.

## 2. Durable local operation
- [x] 2.1 Persist bootstrap identity and policy through the core settings port, retain safe simulation and ephemeral modes, and verify restart, mismatch, policy import and interrupted-dispatch behavior with tests and documentation.

## 3. Full Compose profile
- [x] 3.1 Add volume ownership, health checks, safe full and ephemeral profiles; verify Compose config and isolated image build/start/API/recreation checks where Docker is available, and document startup, persistence and exact limitations.

## 4. Final checks
- [x] 4.1 Run required formatting, strict clippy, locked workspace tests and strict OpenSpec validation; record the storage audit and container evidence.

## Verification results

- Formatting and strict locked workspace clippy passed using cached dependencies.
- All 31 Rust tests passed with PostgreSQL integration cases explicitly enabled (`--include-ignored`) against disposable schemas in the isolated Compose database. No database cases were skipped in that run.
- Core/use-case/runtime/SDK dependency checks passed; concrete adapters remain outside those packages.
- Full and dev Compose configurations validated. PostgreSQL full images built and healthy API/DB services launched in isolated projects.
- Final container smoke passed five simulated paths, API authentication, API UID 65532, PostgreSQL data-directory ownership/named volume, persisted tenant/key fingerprint and policy, rejected identity mismatch, database-only reconnection, full API/DB recreation, original receipt/status replay, key conflict, retained suppression and unchanged message/provider IDs/counts.
- The final smoke polling permits the documented transient unknown state while a claimed attempt is in flight, and still requires eventual submitted acceptance.
- Strict OpenSpec validation and diff whitespace checks passed.
- Test projects and only their disposable volumes were removed. Existing local SQLite files/user volumes were untouched. No production migration/deletion, live provider messages, paid provisioning or deployment occurred.
- Limits: PostgreSQL TLS/pooling, a separate worker, provider callbacks/reconciliation and live recipient delivery remain unverified or unimplemented as documented in docs/COMPOSE.md and docs/DELIVERY_VERIFICATION.md.
