## Why
Saved workspace templates cannot currently be selected in Compose. Authors must be able to select the template they saved, provide its values and send it through existing workspace authorization.

## What Changes
- Add a discoverable saved workspace template source, field discovery and server-rendered preview.
- Submit the existing saved_template request using the workspace session and authoritative saved subject.
- Explain local SMTP rendering and existing sender/domain policy requirements; verify isolated local mailbox delivery.

## Capabilities
### New Capabilities
### Modified Capabilities
- `draft-template-library`: Compose selection, values, preview and authorized saved-template queueing.

## Impact
Web UI and disposable verification tooling. Existing core renderer, snapshot/idempotency logic, SMTP adapter and public HTTP schema remain unchanged. Preserve current uncommitted work, environment files, running services and user data.
