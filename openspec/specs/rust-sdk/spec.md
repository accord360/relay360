# rust-sdk Specification

## Purpose

Allow Rust applications to submit messages and read tenant-scoped delivery status using the same public HTTP contract as direct callers.

## Requirements

### Requirement: Typed HTTP client
The SDK SHALL expose async send and get methods with shared request, receipt, status and API error types. It SHALL forward bearer authentication and the supplied idempotency key, validate its base URL, and avoid automatic send retries.

#### Scenario: Send and read
- **WHEN** a Rust caller sends an email, WhatsApp template or SMS and reads its returned identifier
- **THEN** the SDK uses the public POST and GET endpoints and decodes their typed responses

#### Scenario: API rejection
- **WHEN** the API rejects a request or a connection fails
- **THEN** the SDK exposes a typed API error or transport error without claiming acceptance
