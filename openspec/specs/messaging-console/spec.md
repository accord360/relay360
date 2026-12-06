# messaging-console Specification

## Purpose

Provide a responsive browser console for Relay360's real message submission and status APIs without inventing unsupported account or usage features.

## Requirements

### Requirement: Channel-specific composition
The console SHALL compose transactional/promotional email with text, HTML or template content, approved WhatsApp templates with named parameters, and SMS. It SHALL preserve the request and key for a retry after uncertain acceptance and show queued acceptance separately from provider submission.

#### Scenario: Submit and retry
- **WHEN** a connected caller submits a valid message or retries an uncertain submission
- **THEN** the existing POST endpoint receives the supported channel payload and the same key/payload on retry

#### Scenario: WhatsApp template purpose
- **WHEN** a caller chooses a template preset or custom template
- **THEN** the console explains category is configured server-side and sends template_id and parameters without inventing a purpose field

### Requirement: Accurate lookup and errors
The console SHALL read status by message ID through the existing GET endpoint, display API errors and explain all contract statuses. It SHALL avoid fabricated history, metrics, accounts or teams.

#### Scenario: Read or reject
- **WHEN** lookup succeeds, is forbidden/not found, or the API is unavailable
- **THEN** the console displays current evidence or a useful error without claiming delivery

### Requirement: Safe connection and local operation
The console SHALL keep caller-provided API keys only in tab memory, never bundled or stored persistently. Its proxy SHALL allow only supported message/template routes with caller credentials or a current authorized workspace session, and SHALL never expose provider/server credentials. Full Compose SHALL expose the web app locally with the existing simulated API.

#### Scenario: Disconnect or refresh
- **WHEN** the user disconnects or reloads
- **THEN** the key and credential-associated cached results are cleared

#### Scenario: Unsupported proxy route
- **WHEN** a request targets a different upstream route or cross-origin browser mutation
- **THEN** it is rejected without forwarding credentials
