# Proposal

## Why
Draft Studio incorrectly requires a sending key for saving drafts, while customers expect sending credentials to be needed only for sending. Local users need a durable browser template library without exposing private tenant records.

## What Changes
- Require customer sign-in for all dashboard routes; allow signed-in users to save, reopen, edit and delete browser-local template copies without a sending key, preserving inputs after reload.
- Use authenticated workspace sessions and roles for workspace templates, independently of sending-key connection.
- Restrict key connection calls to the sending flow; protect private message lookup without prompting anonymous users for a sending key.
- Move the standalone API example into a third shared Request body tab reflecting the current draft.

## Capabilities

### New Capabilities
- `draft-template-library`: Browser-local drafts and templates, separate from private workspace storage and sending credentials.

### Modified Capabilities
None; backend and programmatic API authorization remain compatible.

- Add a public landing page at / and protect /dashboard routes on the host and client.
- Use official shadcn CLI sources in the owning shared UI library, with custom adapters and a separate mirrored per-component stories tree.

## Impact
React editor, local browser persistence, dashboard connection actions, shared tab composition, browser tests and documentation. Activate dedicated local Docker identity and minimally reload API/web authentication configuration; preserve the user's open browser session and all backend services/volumes.

Shared UI also provides independent mode and primary/secondary palette controls, root Vitest tests, MIT licensing and updated source/Storybook guidance. Relay360 consumes ModeSwitcher only and retains Emerald. The official registry implementations are canonical; legacy duplicate/native selectors are removed.
