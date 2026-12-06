# Proposal

## Why
Agent360 and Op360 need reusable transactional email without owning rendering logic or buying an email template service. Relay360 should own tenant templates and send rendered messages through its existing SMTP integration.

## What Changes
- Add tenant-scoped saved templates, editing, listing and preview.
- Add explicit `saved_template` content distinct from legacy provider templates.
- Snapshot rendered content at acceptance while comparing original requests for idempotency.
- Add a dashboard editor and usage documentation; preserve all existing sends and channel flags.

## Capabilities
### New Capabilities
- `email-templates`: Tenant-owned transactional template management, safe rendering and immutable queued content.
### Modified Capabilities
None.

## Impact
Core wire types, application use cases, memory/PostgreSQL repositories, authenticated HTTP API, dashboard proxy/editor, Rust SDK shared types and OpenAPI. No paid dependency or deployment.
