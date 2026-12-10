# Proposal

## Why

Dashboard logout currently depends on successful identity introspection, so an outage or revoked token prevents normal local logout. Sending startup accepts NUL/blank private credentials and can escape its sanitized failure handling when the process environment is created.

## What Changes

- Make same-origin local logout idempotent and independent of identity availability, retaining best-effort revocation.
- Reject blank/control-containing private sending credentials before runtime construction and preserve sanitized diagnostics.
- Exercise deployment validation with malformed private files and run disposable capture-only smoke tests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shared-dashboard-identity`: local logout remains available during upstream failures and repeated requests.
- `identity-email-delivery`: malformed private credentials fail closed before process startup.

## Impact

Node dashboard auth and tests; Python sending bootstrap and tests; readiness documentation. No Rust or public messaging API changes, dependency additions, production configuration or deployment.
