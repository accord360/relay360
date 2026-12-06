# smtp-email Specification

## Purpose

Allow operators to send transactional email through their own SMTP server and verify local mailbox receipt independently of third-party email APIs.

## Requirements

### Requirement: SMTP transactional submission
The system SHALL support verified tenant-scoped SMTP sender mappings for transactional text and HTML through the existing durable API and dispatcher, without requiring third-party email API credentials.

#### Scenario: Accepted SMTP message
- **WHEN** the SMTP server accepts a queued transactional message after its content
- **THEN** Relay360 reports Submitted and correlates the attempt with the SMTP message

#### Scenario: Unsupported content or purpose
- **WHEN** an SMTP sender is used for promotional email or a provider template
- **THEN** the API rejects the request through its existing policy error before queueing

#### Scenario: Replay
- **WHEN** the same tenant retries the identical accepted request with its original idempotency key
- **THEN** the original receipt is returned without another SMTP submission

### Requirement: Conservative SMTP outcomes
The system SHALL mark explicit permanent SMTP rejection as Failed and ambiguous or temporary failures as DeliveryUnknown without automatically resending.

#### Scenario: Connection lost
- **WHEN** the SMTP connection closes without a definitive acceptance response
- **THEN** the message becomes DeliveryUnknown and is not automatically resent

#### Scenario: Permanent rejection
- **WHEN** the SMTP server explicitly rejects submission with a permanent error
- **THEN** the message becomes Failed

### Requirement: Explicit SMTP transport configuration
The system SHALL default to required STARTTLS, validate sender addresses and transport settings, require paired authentication references, reject plaintext authentication, and preserve simulation without SMTP I/O.

#### Scenario: Invalid credential pairing
- **WHEN** only one SMTP authentication reference is configured
- **THEN** configuration validation fails

#### Scenario: Simulation
- **WHEN** a valid SMTP message is dispatched in simulation
- **THEN** no SMTP connection is made

### Requirement: Local MTA delivery proof
The opt-in local stack SHALL route fixture email through a real self-hosted MTA into a local mailbox, isolated from the existing stack and public delivery.

#### Scenario: Local verification
- **WHEN** one transactional fixture message is submitted through the isolated API
- **THEN** it reaches Submitted and its unique content is present in the MTA local mailbox

### Requirement: Main Compose profile startup
The main Compose file SHALL expose smtp and full profiles using a single shared API and dashboard. Both profiles SHALL start Postfix automatically with API readiness dependencies. Profile selection SHALL be separate from delivery mode, with full retaining its simulation default and explicit local SMTP settings enabling restricted real delivery.

#### Scenario: Focused SMTP startup
- **WHEN** the main Compose file starts with the smtp profile and local SMTP settings
- **THEN** API, dashboard, PostgreSQL and Postfix start together and fixture email can reach the local mailbox

#### Scenario: Full simulation compatibility
- **WHEN** the main Compose file starts with full and default delivery settings
- **THEN** Postfix starts but API dispatch remains simulated without SMTP submission
