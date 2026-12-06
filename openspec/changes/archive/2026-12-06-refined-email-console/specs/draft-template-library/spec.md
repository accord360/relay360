## ADDED Requirements

### Requirement: Discoverable scoped template library
The editor SHALL automatically load the selected library, show its storage scope, support searching/opening saved templates and expose creation/save actions without requiring an initial load action. Loading and read failures MUST be explicit without replacing draft contents.

#### Scenario: Workspace library opens
- **WHEN** an authenticated member opens workspace templates
- **THEN** existing templates load through the current session and can be opened without a manual load

#### Scenario: Library read fails
- **WHEN** a library read fails
- **THEN** the editor shows a retry action and preserves the current draft

#### Scenario: Change storage scope
- **WHEN** an author switches browser and workspace libraries
- **THEN** each available draft is restored and the selected storage scope remains explicit

### Requirement: Workspace and sending context
The console SHALL expose active workspace selection and role. Sending guidance MUST reflect saved sender/domain state without claiming transport readiness or recipient delivery. Core workflows MUST support narrow layouts and both appearance modes.

#### Scenario: Sender domain is missing
- **WHEN** the workspace has no default sender or matching verified domain
- **THEN** the console identifies the missing step and links to workspace setup

#### Scenario: Domain ownership is verified
- **WHEN** the default sender domain has verified ownership
- **THEN** guidance still identifies operator-approved transport and sender as requirements for live sending
