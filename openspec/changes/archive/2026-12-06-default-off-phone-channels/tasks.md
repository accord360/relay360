# Tasks

## 1. API, dispatch and data gates
- [x] 1.1 Add default-off flags at every policy/gateway boundary; prove default rejection, explicit fixture opt-in, credential-free email startup and conservative queued outcomes.
- [x] 1.2 Add held historical-phone queue marker without deleting data; test migration, history/idempotency and email progress after upgrade.

## 2. Configuration and console
- [x] 2.1 Make default policy SMTP/email-only, merge root default-off flags without exposing secrets, and update Compose/examples/API/SDK/docs and verifiers.
- [x] 2.2 Hide disabled phone workflows and guard stale drafts; verify configuration defaults, opt-in controls and dashboard build/tests.

## 3. Integration
- [x] 3.1 Run required Rust checks and strict OpenSpec validation, then verify isolated default phone rejection plus one real local SMTP mailbox delivery. Remove only containers created for this verification, retaining all existing data.
