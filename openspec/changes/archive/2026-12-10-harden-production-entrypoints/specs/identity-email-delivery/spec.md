## ADDED Requirements

### Requirement: Safe private credential validation
Sending startup and offline deployment validation MUST reject blank, control-containing or undecodable private credentials with sanitized diagnostics before starting the API. A single terminal newline SHALL remain supported; valid credential punctuation MUST be preserved.

#### Scenario: Malformed private credential
- **WHEN** a private credential contains a NUL, control character or only whitespace
- **THEN** configuration fails without printing the credential or starting the API

#### Scenario: Valid private credential
- **WHEN** private credentials contain supported punctuation and one terminal newline
- **THEN** configuration preserves their exact values excluding that terminal newline
