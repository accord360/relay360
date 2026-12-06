# Proposal

## Why
Relay360 needs customer sign-in and shared workspace administration instead of requiring a sending key to use its dashboard. Customer identity must remain independently recoverable when message delivery is unavailable.

## What Changes
- Add dedicated Auth360 Customer Identity deployment configuration and hosted authorization-code sign-in.
- Map verified issuer/subject identities to durable users, workspaces and owner/admin/editor/viewer memberships.
- Add workspace onboarding, selection, membership, API key and branding settings.
- Connect customer-owned domains using authoritative DNS proof; gate live workspace senders on current verification.
- Consume shared Accord360 themes and tabs; preserve unsaved draft preview without a sending key.
- Exclude campaign automation, registrar operations, delivery history and bounce processing.

## Capabilities

### New Capabilities
- `workspace-access`: Customer sessions, workspace membership, roles and tenant-isolated dashboard access.
- `workspace-email-identity`: Branding, domain control verification and verified live sending identities.

### Modified Capabilities
- `email-draft-preview`: Retain public API preview while requiring dashboard sessions and allowing role-authorized workspace operations.
- `messaging-console`: Allow the supported template proxy routes and workspace-session authority alongside existing API-key messaging.

## Impact
Rust incoming/outgoing adapters, PostgreSQL migrations, dashboard server and React routes, OpenAPI, Compose and operator documentation. Auth360 is a read-only reference and independent runtime dependency. No deployment or live sends are performed.
