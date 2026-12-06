# Tasks

## 1. Durable dispatch
- [x] 1.1 Add dispatch ports, policy validation hook, PostgreSQL transactional acceptance/claims/outcomes and runtime; verify restart, replay, isolation and uncertain-attempt tests and document storage behavior.

## 2. Providers and configuration
- [x] 2.1 Add SendGrid, Gupshup and Twilio gateways and tenant-scoped reloadable policy configuration; verify payload mappings, template categories, permissions, failures and configuration rejection with fixture tests; document provider prerequisites.

## 3. SDK and integration
- [x] 3.1 Add typed async Rust SDK and delivery bootstrap; verify each channel and purpose from HTTP and SDK through local provider fixtures, including API errors and replay; update OpenAPI and examples.

## 4. Verification
- [x] 4.1 Run formatting, strict clippy, workspace tests and strict OpenSpec validation; record audit, evidence and exact external blockers.

## Workflow follow-up
- Keep the completed change available for review before archiving.

## Verification results

- Formatting check passed.
- Strict locked workspace clippy passed using cached dependencies (`--offline`).
- Prior fixture validation passed; final PostgreSQL-backed evidence is tracked in persistent-full-compose and docs/DELIVERY_VERIFICATION.md.
- Strict change and all-artifact OpenSpec validation passed.
- Diff whitespace check passed.
- No live sends or paid provisioning. Provider credentials, verified senders, approved templates and authorized live recipients are absent; see docs/DELIVERY_VERIFICATION.md for exact per-channel prerequisites.
- Provider acceptance is verified only with fixtures. Delivery callbacks, automatic reconciliation, dedicated MM Lite v3 and a separately deployed worker remain explicitly documented implementation limits.
