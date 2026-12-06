# email-templates Specification

## Purpose

Provide tenant-owned reusable transactional email templates rendered by Relay360 for existing SMTP delivery.

## Requirements

### Requirement: Tenant template management
The system SHALL allow authenticated callers to list, save and preview their tenant's named subject and text or HTML templates using existing caller authorization.

#### Scenario: Edit and preview
- **WHEN** a caller saves a valid template and previews it with matching example values
- **THEN** the rendered subject and body are returned without sending email

#### Scenario: Tenant boundary
- **WHEN** another tenant lists or submits a template with the same name
- **THEN** only that tenant's template is visible or a not-found response is returned

### Requirement: Safe bounded rendering
The system SHALL reject invalid syntax, missing or extra values, oversized content, subject header injection and unsafe HTML placeholder contexts. HTML text and quoted link substitutions MUST be escaped, and link values MUST use HTTP or HTTPS.

#### Scenario: Unsafe value
- **WHEN** a value contains HTML markup in a text placeholder
- **THEN** it is escaped in HTML output

#### Scenario: Invalid request
- **WHEN** required values are missing or a subject value introduces a newline
- **THEN** the request is rejected before queue acceptance

### Requirement: Stable acceptance and compatibility
The system SHALL snapshot rendered transactional messages at acceptance and compare original requests for idempotency. Existing raw and explicitly configured provider-template sends MUST retain their behavior.

#### Scenario: Edit after acceptance
- **WHEN** a template is changed after a send is accepted
- **THEN** queued content is unchanged and replaying the original key and values returns its original receipt

#### Scenario: Changed values
- **WHEN** a caller reuses an accepted key with different values
- **THEN** an idempotency conflict is returned

#### Scenario: Storage failure
- **WHEN** template storage is unavailable
- **THEN** new template sends fail without accepting a partial message

### Requirement: Dashboard editor
The dashboard SHALL allow connected callers to select, create and edit templates and preview unsaved drafts using example values without sending mail.

#### Scenario: Draft preview
- **WHEN** an editor previews an HTML draft
- **THEN** the dashboard displays its rendered subject and isolated HTML preview
