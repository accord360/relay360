# email-draft-preview Specification

## Purpose

Allow people to render their supplied email drafts before connecting an API key while preserving private template management and sending authorization.

## Requirements

### Requirement: Public stateless draft preview
The API SHALL preview supplied draft subject, body, format and values without an API key, storage access, queue acceptance or sending. Authenticated dashboard editors SHALL preview current form inputs, including unnamed drafts and edits to loaded templates, without a sending key or saving. Dashboard HTML SHALL still require a customer session.

#### Scenario: Disconnected draft
- **WHEN** a signed-in user without a sending key previews a valid draft
- **THEN** its rendered subject and body are displayed without sending or saving

#### Scenario: Loaded draft edits
- **WHEN** a connected user loads a saved template, edits its form inputs and previews
- **THEN** the current inputs are rendered without updating the saved version

### Requirement: Preserve validation and isolation
Preview SHALL retain bounded JSON requests, existing template syntax and value validation, HTML escaping and isolated HTML display. Saved-template reads and mutations and message operations SHALL require a valid tenant API key or a current workspace session with the required role.

#### Scenario: Invalid draft
- **WHEN** an anonymous preview has missing or extra values, unsafe HTML substitution or subject header injection
- **THEN** the preview fails validation without accepting a message

#### Scenario: Private operations
- **WHEN** a caller with neither a valid key nor a workspace session lists or saves templates or submits a message
- **THEN** the operation is rejected as unauthenticated

#### Scenario: Browser isolation
- **WHEN** a signed-in browser without a sending key previews HTML
- **THEN** same-origin and request limits are enforced and rendered HTML stays in the restricted sandbox
