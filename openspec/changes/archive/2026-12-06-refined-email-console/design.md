## Context
The current console uses Accord360 UI, authenticated workspace APIs, browser-local drafts and a role-aware template editor. Preserve those boundaries and existing data formats.

## Goals / Non-Goals
Make workspace selection, storage scope and template creation/save discoverable. Retain supported channels, safe retry behavior and role enforcement. No provider readiness API, delivery history, auth changes or running-service changes.

## Decisions
Use shared Select/Button/Card/Tabs controls and semantic workflow layouts. Load workspace templates through existing session-authorized GET; abort stale requests and clear old list data on scope change. Keep local templates in existing storage. Keep drafts per scope and restore them on library switches. A sticky editor toolbar exposes Save independently of tabs and scrolling. Derive sender guidance only from default sender and matching verified domain; operator transport approval remains explicitly unconfirmed. Use token-based CSS for responsive light/dark layouts. Validate on a separate loopback preview with intercepted fixture APIs, without touching the running signed-in dashboard.

## Risks / Trade-offs
Automatic loading introduces an initial read; show recoverable errors and never overwrite draft content with list results. Browser storage can fail; preserve truthful errors. Workspace switching intentionally remounts scoped workflows and invalidates cached authority. The UI cannot prove SMTP readiness or recipient delivery.
