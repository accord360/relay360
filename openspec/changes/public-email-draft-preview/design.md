# Design

## Context
Preview already renders only TemplatePreview inputs through the core renderer. It is accidentally included in authenticated routes and proxy guards, and the button requires a key.

## Goals / Non-Goals
Enable public stateless preview. Preserve all storage, tenant and delivery authorization. No rendering-engine changes, deployment or delivery.

## Decisions
Register only POST preview after the API authentication route layer. Explicitly exempt only that exact proxy operation from credential requirements while preserving origin, JSON, body size and route allowlists. Do not forward credentials on preview. The editor sends current draft inputs; an empty name uses the preview-only name `draft`, keeping API template validation unchanged. Keep the iframe sandbox and CSP unchanged. A client-side renderer was rejected because it would duplicate security-sensitive logic.

## Risks / Trade-offs
Public rendering consumes compute → keep existing body and renderer limits. Existing running services will retain old code → rebuild/restart from this checkout to activate all three changes. The earlier unsynced email-template spec describes preview under connected callers; this change makes the draft-only exception explicit without altering tenant management.

## Migration Plan
No database migration. Rebuild dashboard and API together; roll back routing, proxy and editor changes together if needed.
