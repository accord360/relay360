# message-delivery Specification

## Purpose

Provide durable, policy-controlled dispatch from Relay360's existing messaging API to configured channel providers.

## Requirements

### Requirement: Durable acceptance and conservative dispatch
The system SHALL atomically retain the tenant-scoped message, receipt and dispatch job across restart. A claimed attempt SHALL be recorded before contacting a provider. Uncertain acceptance SHALL never be automatically resent.

#### Scenario: Replay and conflict
- **WHEN** an accepted key is reused after restart
- **THEN** the same request returns its original receipt and a different request conflicts without another job

#### Scenario: Interrupted attempt
- **WHEN** dispatch is interrupted after claiming a message
- **THEN** its status remains delivery_unknown and automatic dispatch does not resend it

### Requirement: Channel delivery and truthful status
The system SHALL dispatch email through SendGrid, WhatsApp Business approved text templates through Gupshup, and SMS through Twilio. Provider acceptance SHALL produce submitted, never delivered. Permanent rejection SHALL fail the message and ambiguous responses SHALL produce delivery_unknown.

#### Scenario: Successful submission
- **WHEN** a provider fixture accepts any supported channel
- **THEN** status becomes submitted and the provider identifier is retained

#### Scenario: Rejection or uncertainty
- **WHEN** a provider permanently rejects or returns an ambiguous outcome
- **THEN** the message becomes failed or delivery_unknown respectively

### Requirement: Sender and recipient policy
The system SHALL scope configured senders and recipient permissions to tenants and channels. Promotional email SHALL require consent and unsubscribe configuration. WhatsApp SHALL require opt-in, approved template category and exact configured parameter names. Policy SHALL be checked at acceptance and before dispatch.

#### Scenario: Promotional email unsubscribe
- **WHEN** a recipient is suppressed after acceptance but before dispatch
- **THEN** no provider send occurs and the message becomes suppressed

#### Scenario: WhatsApp category routing
- **WHEN** a utility, authentication or marketing template is submitted
- **THEN** the configured approved template and explicit parameter order are used; marketing requires promotional permission in addition to WhatsApp opt-in

#### Scenario: Invalid configuration or payload
- **WHEN** a template is unconfigured, parameters differ, sender belongs to another tenant, or required permissions are absent
- **THEN** acceptance is rejected before any provider call
