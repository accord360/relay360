# channel-availability Specification

## Purpose

Keep owned SMTP email as the normal internal messaging route while preventing phone sends unless the operator explicitly enables each channel.

## Requirements

### Requirement: Explicit phone opt-in
SMS and WhatsApp SHALL default off independently. Disabled channels SHALL reject new submissions with the existing 403 policy response and SHALL not invoke providers at dispatch or gateway boundaries. Disabled phone mappings SHALL require no provider credentials.

#### Scenario: Default submission
- **WHEN** an authenticated caller submits SMS or WhatsApp without explicit channel enablement
- **THEN** the API returns 403 and no message is queued or provider contacted

#### Scenario: Explicit enablement
- **WHEN** an operator enables a channel with valid sender policy and required credentials
- **THEN** that channel uses the existing validation, consent, idempotency and conservative delivery behavior

#### Scenario: Disabled queued work
- **WHEN** a newly accepted phone job is dispatched after its channel has been disabled
- **THEN** it becomes Suppressed without provider I/O and is not released by re-enabling

### Requirement: Preserve historical work safely
Existing messages, sender policy, receipts and history SHALL be retained. Pre-upgrade phone jobs SHALL remain held even after opt-in, without blocking email jobs or being automatically retried.

#### Scenario: Upgrade and enable
- **WHEN** a database with queued historical phone messages is upgraded and phone channels later enabled
- **THEN** those messages remain held with their original receipts/status, while new permitted email can dispatch

### Requirement: SMTP-first defaults and UI
The default policy SHALL use owned SMTP email without paid-provider credentials. The dashboard SHALL hide disabled phone compose workflows and refuse stale disabled-channel submissions while the API remains authoritative.

#### Scenario: Default console
- **WHEN** the default dashboard configuration loads
- **THEN** Email is available and SMS and WhatsApp compose controls are absent

#### Scenario: SMTP fixture delivery
- **WHEN** one authorized transactional fixture email is sent through the isolated normal API/dispatcher
- **THEN** it reaches SMTP acceptance and exactly one matching local Postfix mailbox message is observed
