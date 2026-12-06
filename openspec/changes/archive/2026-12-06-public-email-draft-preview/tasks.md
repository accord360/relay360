# Tasks

## 1. API and contract
- [x] 1.1 Expose only draft preview publicly and update OpenAPI/docs; verify anonymous rendering, validation and protected operations with HTTP tests.

## 2. Dashboard
- [x] 2.1 Allow anonymous preview through the proxy with origin/body guards and regression tests.
- [x] 2.2 Enable disconnected preview of current inputs, preserve HTML isolation, and verify unnamed/new and edited loaded drafts with browser tests.

## 3. Integration
- [x] 3.1 Run Rust formatting, clippy and workspace tests, dashboard build/proxy/browser checks and strict OpenSpec validation; record results and startup requirements.

## Verification results
- `cargo fmt --all -- --check`: passed.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: passed.
- `cargo test --workspace --locked`: passed (database-dependent tests remain ignored by their existing defaults).
- Dashboard `npm run build`: passed.
- Proxy `node --test server/*.test.mjs`: 6 passed.
- `RELAY360_E2E_URL=http://127.0.0.1:3180 RELAY360_E2E_PREVIEW_STACK=1 npm run test:e2e`: 11 passed, 1 PostgreSQL-stack test skipped. The isolated API on port 3181 reported ephemeral queue only; no delivery worker or provider was configured. Covers public preview through real proxy/API, escaping, validation, loaded draft editing, saved state unchanged, connect-to-send and authenticated queue acceptance.
- `openspec validate --all --strict --no-interactive`: 7 changes passed.
- Main working folder and existing running stack were not modified. Rebuild/restart API and dashboard using this checkout (or apply the focused patch to the existing main working folder before rebuilding). No database migration or configuration change is required.
