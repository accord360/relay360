# draft-template-library Specification

## Purpose

Let authenticated customers author and manage templates independently of sending credentials, with clear local and workspace persistence.

## Requirements

### Requirement: Session-authorized templates
Workspace template operations SHALL use the customer session and current role, independently of any sending key. Viewers MUST remain read-only and nonmembers MUST remain denied.

#### Scenario: Save without a key
- **WHEN** a signed-in editor saves a template without connecting a sending key
- **THEN** it is saved to the selected workspace and can be loaded after reload

#### Scenario: Role and tenant rejection
- **WHEN** a viewer attempts a workspace save or a nonmember requests another workspace
- **THEN** the operation is denied without exposing tenant records

### Requirement: Local template copies
Signed-in users SHALL be able to save, reopen, edit and delete browser-local template copies without a sending key. The UI MUST distinguish local copies from API-registered workspace templates and report storage failures truthfully.

#### Scenario: Reload local copy
- **WHEN** a signed-in user saves a local template and reloads
- **THEN** the template can be reopened and its inputs are preserved

#### Scenario: Browser storage failure
- **WHEN** browser storage rejects a template save
- **THEN** the UI reports failure and does not claim that the template was saved

### Requirement: Editor tabs and request context
The editor SHALL expose Build, Preview and Request body in that order. Tab switches MUST preserve inputs; Request body MUST reflect the unsaved draft and example values. The standalone Use from your app section SHALL be removed.

#### Scenario: Unsaved request example
- **WHEN** an author edits content and opens Request body
- **THEN** the request uses the current render without saving or sending

### Requirement: Public home and private dashboard
Root SHALL render a public landing page. All dashboard pages MUST live under /dashboard and require a valid customer session before HTML delivery and client rendering. Anonymous unknown frontend routes SHALL redirect home; authenticated unknown routes SHALL redirect to /dashboard. Valid API routes, callbacks and assets MUST retain their behavior.

#### Scenario: Direct anonymous dashboard request
- **WHEN** an anonymous browser directly loads or refreshes a dashboard or legacy dashboard URL
- **THEN** it redirects to / without exposing protected content

#### Scenario: Signed-in route fallback
- **WHEN** a signed-in browser opens an unknown frontend URL
- **THEN** it redirects to /dashboard

### Requirement: Shared appearance control
Relay360 SHALL use the shared Accord360 UI AppearancePicker with a keyboard-accessible Dark mode switch and Accent selector on the landing page and dashboard. Both roots SHALL share persisted mode and accent choices.

#### Scenario: System preference
- **WHEN** the device appearance changes without an explicit mode override
- **THEN** the shared theme follows the device

#### Scenario: Saved appearance
- **WHEN** a visitor enables dark mode and selects Indigo then reloads
- **THEN** dark mode and Indigo remain active

### Requirement: Operational local identity
The local Compose setup SHALL run a dedicated Auth360 API/UI/database and independent capture mail transport, provision the Relay360 directory/client and enable actual hosted sign-in on the running dashboard without replacing messaging storage or SMTP.

#### Scenario: Local hosted sign-in
- **WHEN** a local customer completes hosted signup and captured email verification
- **THEN** Relay360 opens the authenticated dashboard and workspace templates can be saved without a sending key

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

### Requirement: Compose saved workspace templates
Compose SHALL list saved templates from the active workspace session, accept named values and render preview using the existing server renderer. Sending SHALL use saved_template name/values through the current workspace session, with the saved subject authoritative. Browser-only drafts MUST be distinguished from saved workspace templates.

#### Scenario: Select and send a saved template
- **WHEN** an authorized author selects a workspace template and supplies valid values
- **THEN** Compose shows its rendered subject/content and queues it under existing sender policy without requiring a separate API key

#### Scenario: Unavailable or empty library
- **WHEN** the workspace library is loading, unavailable or empty
- **THEN** Compose shows its state with refresh or template-save guidance and does not submit an invalid selection

#### Scenario: Invalid rendering or viewer role
- **WHEN** values cannot render or the workspace role is read only
- **THEN** Compose prevents queueing while preserving entered content

#### Scenario: Local SMTP saved-template delivery
- **WHEN** a saved transactional template is accepted under an explicitly provisioned local workspace SMTP policy
- **THEN** the server snapshots rendered subject and text/HTML for SMTP and exact retries replay the original acceptance without another mailbox delivery

#### Scenario: Workspace sender is unprovisioned
- **WHEN** a Local SMTP workspace has no matching approved sender/domain evidence
- **THEN** existing authorization denies sending and Compose explains the required operator setup without changing tenant or falling back to another sender

### Requirement: On-demand editor tools
Relay360 SHALL give Compose and Email templates the available content width and offer request preview and saved template browsing in dismissible drawers.

#### Scenario: Inspect a draft
- **WHEN** the author opens request preview and dismisses it
- **THEN** the draft remains unchanged and no message is sent

#### Scenario: Browse templates
- **WHEN** the author opens Browse templates and selects a saved template
- **THEN** the drawer closes and the selected template opens in the editor

#### Scenario: Keyboard dismissal
- **WHEN** the author presses Escape in a drawer
- **THEN** focus returns to the opening button
