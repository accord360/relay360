## Why
The dashboard obscures template storage and common actions. Workspace context, saved content and sender readiness need a coherent hierarchy for reliable transactional email workflows.

## What Changes
- Add a discoverable workspace switcher and consistent workflow headings.
- Automatically load the selected template library, with searchable saved content, explicit storage scope, loading/errors and persistent save actions.
- Show truthful sender/domain guidance and refine compose, lookup and settings layouts across screen sizes and themes.

## Capabilities
### New Capabilities
### Modified Capabilities
- `draft-template-library`: Discoverable scoped libraries and editor actions, workspace context and truthful sender guidance.
- `email-template-editor`: Reconcile the three current tabs and shared sticky save action with the earlier two-tab requirement.

## Impact
Web UI, browser tests and documentation only. No HTTP contract, server authorization or Rust changes. Preserve existing environment files, drafts and data. Do not modify running containers.
