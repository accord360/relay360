# Proposal

## Why
Draft rendering uses only supplied inputs, but disconnected users cannot preview because the UI, proxy and API require a key. Enable preview before connecting while retaining private template management and sending.

## What Changes
- Allow anonymous POST draft preview through the dashboard proxy and API.
- Preview current form inputs, including edits to loaded templates, using existing rendering and validation.
- Keep saved-template reads, writes and message operations authenticated.
- Document the public operation in OpenAPI and add regression coverage.

## Capabilities

### New Capabilities
- `email-draft-preview`: Public, bounded rendering of supplied email drafts without storage access or delivery.

### Modified Capabilities
None; reusable-email-templates remains an active, unsynced change.

## Impact
HTTP routing, dashboard editor and proxy, OpenAPI, documentation and regression tests. No new dependencies or provider calls.
