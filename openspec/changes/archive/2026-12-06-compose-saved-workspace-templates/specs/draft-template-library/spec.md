## ADDED Requirements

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
