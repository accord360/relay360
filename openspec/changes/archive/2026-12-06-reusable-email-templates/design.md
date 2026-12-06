# Design

## Context
See proposal.md. Acceptance is centralized in Application; PostgreSQL stores a JSON request and claims jobs in process. The dashboard uses caller credentials through a restricted same-origin proxy.

## Goals / Non-Goals
Goals: preserve current entry points and delivery policy while adding tenant-owned templates.
Non-goals: provider template migration, template deletion, version history, rich visual authoring, phone templates or deployment.

## Decisions
- Explicit saved_template content with name and string values distinguishes local rendering from legacy provider templates. Subject defaults only for this new content; Relay360 renders the saved subject.
- Small interpolation grammar: {{name}} in subjects/text/HTML text; {{url:name}} only as the complete double-quoted href value. Reject other tag contexts, scripts/styles, expressions and raw interpolation. HTTP(S) links only. This bounds context validation without introducing a general scripting engine.
- TemplateStore port with memory and PostgreSQL implementations; upsert per tenant/name, last writer wins. A list returns full bounded records for simple editing.
- ValidatedSubmission retains original request and rendered request. Repository comparisons use original; PostgreSQL stores original payload and an additional delivery payload atomically. Existing rows fall back to original payload. Dispatch uses rendered snapshot.
- Existing keys authorize management, consistent with service trust model; no new roles. Preview uses the same renderer without acceptance. Browser preview has empty sandbox and restrictive CSP.

## Risks / Trade-offs
- Trusted template authors can write HTML → sandbox previews; placeholder contexts are restricted. No general HTML sanitizer is promised.
- Concurrent edits are last writer wins → document this and snapshot accepted sends.
- Process-local templates disappear on restart → durable mode uses PostgreSQL.

## Migration Plan
Add an idempotent template table and nullable delivery_payload column during existing serialized startup migrations. Old messages retain existing behavior. Keep this change active for review; do not archive automatically.
