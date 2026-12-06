# Proposal

## Why
Relay360 accepts messages but cannot dispatch them and has no SDK. Complete the developer delivery surface without adding customer signup or usage UI.

## What Changes
- Add durable single-process PostgreSQL acceptance, dispatch claims, attempts, and status storage alongside the existing memory fixture.
- Add SendGrid email, Gupshup WhatsApp Business template, and Twilio SMS gateways with explicit server-side sender configuration.
- Require recipient permissions, template category and parameter validation, and email unsubscribe configuration; recheck policy before dispatch.
- Add an async Rust HTTP SDK using the existing endpoints and shared wire types.
- Verify HTTP and SDK paths with local provider fixtures; document external delivery prerequisites and status limitations.

## Capabilities

### New Capabilities
- `message-delivery`: Durable acceptance and conservative provider dispatch for email, WhatsApp and SMS.
- `rust-sdk`: Typed authenticated message submission and reads over HTTP.

### Modified Capabilities
None.

## Impact
Core ports and contract, application policy, storage, providers, SDK, incoming API handling and bootstrap, documentation and locked dependencies. Existing POST/GET response shapes and local queue-only mode remain available. No live sends or paid provisioning.
