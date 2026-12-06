# Proposal

## Why
Editing and rendering share one long editor view. Build and Preview tabs provide a focused workflow and automatically preview the current draft without a separate action.

## What Changes
- Add accessible keyboard-operable Build and Preview tabs while preserving editor state.
- Render current unsaved inputs and example values on entering Preview, with examples and loading/errors alongside the result.
- Cancel obsolete preview requests and prevent stale results after edits or draft selection.
- Preserve no-key preview and authenticated management/sending.

## Capabilities
### New Capabilities
- `email-template-editor`: Stateful Build and Preview workflow for draft and saved email templates.
### Modified Capabilities
None; related template changes remain active and unsynced.

## Impact
Dashboard editor, styles, browser regression tests and template documentation. No API, provider, dependency or authentication changes.
