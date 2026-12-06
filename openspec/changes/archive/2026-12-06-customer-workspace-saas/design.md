# Design

## Context
See proposal.md. Current messages/templates are tenant-scoped. The Node same-origin host currently proxies caller keys and Rust owns PostgreSQL delivery. Auth360's platform uses a dedicated customer directory and verified code-only client.

## Goals / Non-Goals
Preserve API compatibility and public preview while introducing durable workspace authority. No registrar, campaigns, bounce processing or delivery-history expansion.

## Decisions
- Use Node's server-side code flow and built-in cryptography for ES256/RS256 ID tokens. Keep opaque, bounded, process-local sessions and provider tokens on the host; restart requires sign-in. Perform online introspection for protected requests so upstream revocation fails closed. No refresh-token persistence in this slice; expire at access-token expiry.
- Trust only an independently configured high-entropy dashboard gateway secret over private transport. The host sends verified issuer/subject evidence; Rust checks that secret and resolves durable memberships. Never accept browser identity headers. A public direct bearer-token API remains separate.
- Persist users, workspaces, members, hashed invite handles, hashed API keys, branding and DNS challenges in PostgreSQL. Use atomic role predicates and transactions for owner invariants. Invitations are explicit copyable links, never sent by Relay360.
- Resolve workspace branding through the template-store port when rendering saved-template sends, before atomic acceptance. Public preview accepts optional supplied branding without reading tenant storage; raw API content remains caller-owned. Existing original-request idempotency preserves accepted branded snapshots.
- Keep transport provisioning operator-owned. A workspace cannot choose SMTP hosts or credentials. Live delivery for any workspace must additionally match a freshly verified owned domain and the current default sender; policy checks run again at dispatch.
- Verify ownership TXT through authoritative nameservers, with bounded DNS timeouts; verification evidence expires after seven days and can be refreshed. Publish provider-specific SPF/DKIM/DMARC instructions separately; ownership alone does not attest deliverability.
- Keep Auth360 API/UI/database/SMTP independent in a separate Compose project with its own local capture service and directory. Never modify the reference project.
- Consume versioned Accord360 UI exports for themes and tabs once the shared-package chat finishes.

## Risks / Trade-offs
- Process-local dashboard sessions → bounded memory, short expiry, restart signs out; one host or sticky routing required.
- Gateway secret grants identity assertion authority → independent secret, private backend network, TLS between hosts, never expose it to browser configuration.
- DNS evidence can stale → seven-day expiry plus explicit refresh and gate at acceptance/dispatch; production operators provision provider DNS records.
- Existing operator API identity remains available → workspace keys are additive; legacy operator tenant behavior stays compatible.

## Migration Plan
Add idempotent PostgreSQL migration. SaaS routes are disabled without gateway settings. Configure a dedicated Auth360 deployment/client before enabling sign-in. Rollback disables dashboard OIDC while retaining durable data and existing keys. Do not run deployments as part of this change.
