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
Relay360 SHALL consume an Auth360-inspired System/Light/Dark control owned by Accord360 UI, with persistence, system following and keyboard access.

#### Scenario: System preference
- **WHEN** System is selected and the device appearance changes
- **THEN** the shared theme follows the device and the saved preference remains System

### Requirement: Operational local identity
The local Compose setup SHALL run a dedicated Auth360 API/UI/database and independent capture mail transport, provision the Relay360 directory/client and enable actual hosted sign-in on the running dashboard without replacing messaging storage or SMTP.

#### Scenario: Local hosted sign-in
- **WHEN** a local customer completes hosted signup and captured email verification
- **THEN** Relay360 opens the authenticated dashboard and workspace templates can be saved without a sending key
