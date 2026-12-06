# identity-email-delivery Specification

## Purpose

Deliver identity verification and recovery mail independently through durable transactional service-key submissions.

## Requirements

### Requirement: Independent sending authority

Relay360 SHALL accept tenant-scoped service keys and dispatch durably without Auth360 or a dashboard running.

#### Scenario: Independent dispatch

- **WHEN** Auth360 and dashboards are absent and a valid service key submits transactional mail
- **THEN** Relay360 queues and dispatches it, while invalid keys are denied

### Requirement: Stable acceptance retries

Auth360 SHALL acknowledge only validated API acceptance and reuse the same payload and idempotency key on ambiguous retries. It MUST preserve pending work on transient failure and MUST NOT log secrets or links.

#### Scenario: Acceptance response lost

- **WHEN** Relay360 commits acceptance but the response is lost
- **THEN** the Auth360 retry obtains the original receipt without enqueueing a duplicate

#### Scenario: Transient failure

- **WHEN** the API times out or returns an error
- **THEN** Auth360 retains bounded retry work instead of claiming successful handoff

### Requirement: Explicit compatible transports

Auth360 SHALL support optional Relay360 delivery and retain independently configured SMTP without silent fallback.

#### Scenario: Hosted identity mail

- **WHEN** signup or recovery runs with Relay360 selected
- **THEN** mail follows the same transactional API path in local and deployment configurations

### Requirement: Local and production separation

The local configuration SHALL use capture SMTP. Deployment MUST require private secrets, durable storage, authenticated TLS SMTP and an exact operator-verified sender/domain, with no capture service or default credentials.

#### Scenario: Missing production settings

- **WHEN** required secrets, TLS or verified sender settings are absent
- **THEN** production startup fails closed
