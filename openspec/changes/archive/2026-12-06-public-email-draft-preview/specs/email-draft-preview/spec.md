## Purpose
Allow people to render their supplied email drafts before connecting an API key while preserving private template management and sending authorization.

## ADDED Requirements

### Requirement: Public stateless draft preview
The API and dashboard SHALL preview supplied draft subject, body, format and example values without an API key, storage access, queue acceptance or sending. The editor SHALL preview its current form inputs, including edits to loaded templates. An unnamed editor draft SHALL be previewable without saving.

#### Scenario: Disconnected draft
- **WHEN** a disconnected user previews a valid draft
- **THEN** its rendered subject and body are displayed without sending or saving

#### Scenario: Loaded draft edits
- **WHEN** a connected user loads a saved template, edits its form inputs and previews
- **THEN** the current inputs are rendered without updating the saved version

### Requirement: Preserve validation and isolation
Preview SHALL retain bounded JSON requests, existing template syntax and value validation, HTML escaping and isolated HTML display. Saved-template reads and mutations and message operations SHALL still require a valid tenant API key.

#### Scenario: Invalid draft
- **WHEN** an anonymous preview has missing or extra values, unsafe HTML substitution or subject header injection
- **THEN** the preview fails validation without accepting a message

#### Scenario: Private operations
- **WHEN** a caller without a valid key lists or saves templates or submits a message
- **THEN** the operation is rejected as unauthenticated

#### Scenario: Browser isolation
- **WHEN** an anonymous browser previews HTML
- **THEN** same-origin and request limits are enforced and rendered HTML stays in the restricted sandbox
