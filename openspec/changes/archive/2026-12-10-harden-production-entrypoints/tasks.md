# Tasks

## 1. Dashboard logout

- [x] 1.1 Add outage, revoked/absent-session, repeat and Origin rejection regression cases; implement local logout before identity checks; verify Node server tests and document semantics.

## 2. Sending private inputs

- [x] 2.1 Reject blank/control-containing secret files while preserving valid punctuation; verify unit cases plus real offline deployment validator success/failure and document accepted file format.

## 3. Integration readiness

- [x] 3.1 Run the web build/browser checks and disposable sending capture stack; record exact outcomes and cleanup.
- [x] 3.2 Write a readiness report distinguishing verified repository behavior from remaining production inputs/approvals; validate the named change and all OpenSpec artifacts strictly.

## Verification record

See docs/PRODUCTION_READINESS.md for commands, results, limits and rollout gates. No Rust or public messaging contract changed. The full Rust suite was not rerun; the locked API image build and actual durable HTTP/capture smoke passed. Production and external delivery were not exercised.
