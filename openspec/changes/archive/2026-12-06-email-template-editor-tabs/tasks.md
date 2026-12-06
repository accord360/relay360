# Tasks

## 1. Editor workflow
- [x] 1.1 Add accessible Build/Preview panels, automatic cancellable rendering and inline examples/status; verify type checking and browser interactions.
- [x] 1.2 Document the tab workflow and update regressions for saved and anonymous drafts, invalid values, failure/retry, keyboard operation and obsolete results; verify browser tests.

## 2. Apply and verification
- [x] 2.1 Apply the reviewed changes to the main folder preserving unrelated and staged work; verify contents and unchanged staging.
- [x] 2.2 Run dashboard build/type checking, proxy/browser checks and strict spec validation without changing running services; record results and restart requirements.

## Verification results
- Isolated checkout: TypeScript/production build passed; 11 browser UI tests passed, 2 stack tests skipped.
- Main folder: TypeScript and Vite build passed with output in `/private/tmp/relay360-tabs-main-dist`, leaving existing served assets untouched.
- Main folder: 6 proxy tests passed.
- Main folder: browser checks against its source on temporary port 3186 and an ephemeral queue-only API on 3187 passed: 12 tests, 1 PostgreSQL test skipped. Includes real automatic no-key preview, HTML isolation, validation, unsaved loaded-template edits, connect-to-send, keyboard interaction, state preservation, failure/retry and obsolete-response handling. No delivery worker or provider was configured.
- Strict OpenSpec validation passed for all 8 changes. No Rust source/API/auth changes; Rust checks were not rerun for this UI-only change.
- Existing source and staging were fingerprinted before application; the focused patch preserved unrelated files and the staging area.
- User services were not stopped or restarted; only the temporary test servers were stopped. No commit, deployment or email delivery.
- To load in the normal Compose console, rebuild/recreate web only from the main root: `docker compose --profile full up --build -d --no-deps web`, then refresh `/templates`. Existing API must already include the previously applied public draft-preview fix. If that earlier API change has not been rebuilt yet, rebuild both `api web` instead.
