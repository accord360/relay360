# Design

## Context
The existing API and application validate requests, enforce email promotion policy and atomically accept into process-local storage. No runtime, provider implementation or SDK exists. README names SendGrid, Gupshup and Twilio as reference services rather than existing integrations.

## Goals / Non-Goals
Goals: real provider submission with durable receipts and conservative recovery, reusable HTTP SDK, fixture-backed verification.
Non-goals: signup UI, paid provisioning, live sends, campaigns and provider callback ingestion. Submitted is provider acceptance only; no automatic transition to delivered without verified evidence.

## Decisions
- PostgreSQL is the durable backend required by the user. Connections, migrations and repositories live in outgoing adapters. Use transactions, uniqueness constraints and row-lock claims to prevent duplicate work.
- Embed a serial background dispatcher in the API host. Retain queue-only local mode. Persist delivery_unknown at claim time, before network I/O; crashes therefore cannot cause automatic duplicate sends. Definite rejections terminate rather than retry in this release.
- Use tenant/sender configuration and a persistent PostgreSQL policy record seeded from JSON; explicit imports replace it atomically. File-based constructors remain for fixtures/custom hosts. Credentials are environment references, never public request fields. Validate sender/channel/template compatibility before acceptance. Configured template categories determine WhatsApp purpose, preserving the existing wire payload.
- Gupshup Business API uses its documented template endpoint for approved templates, including marketing; MM Lite onboarding/routing is configured with Gupshup, never silently provisioned. Template mappings explicitly order named parameters and record utility/authentication/marketing category.
- SendGrid promotional mail includes ASM and an unsubscribe placeholder/link. Text, HTML and configured dynamic templates are supported.
- Disable redirects and use bounded HTTP timeouts. Timeout, 5xx and malformed success are uncertain; provider 4xx are terminal. Preserve provider IDs for operator investigation. No automatic resubmission of uncertain sends.
- SDK depends only on core and HTTP libraries. Wire schema stays compatible; WhatsApp purpose is derived from the operator's approved template mapping, not a new public field.

## Risks / Trade-offs
- The embedded worker uses a shared async PostgreSQL connection → document current capacity boundaries and retain core ports.
- No verified webhook ingestion → report submitted honestly, document callback work separately and retain provider IDs for reconciliation.
- Operator configuration can misstate approvals or consent → fail closed on missing records, reload policies before sends, document required provider approval evidence.
- Live delivery cannot be established by fixtures → provide exact prerequisites and never label fixture acceptance delivered.

## Migration Plan
Existing queue-only configuration stays supported. Delivery mode is opt-in with a PostgreSQL connection URL and initial policy seed file. Stop the API before changing sender/template integration identity; keep the database and credentials backed up. Returning to queue-only mode leaves the durable database intact.
