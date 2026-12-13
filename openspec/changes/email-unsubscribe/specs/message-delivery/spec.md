## ADDED Requirements
### Requirement: Recipient email unsubscribe
With a public unsubscribe origin configured, Relay360 SHALL provide a confirmation link in outbound email. A confirmed opt-out SHALL block all email purposes within that tenant and mailbox.
#### Scenario: Confirm an unsubscribe
- **WHEN** a recipient opens a link and then confirms by POST
- **THEN** only the POST records the opt-out and repeating it succeeds
#### Scenario: Invalid link
- **WHEN** an unknown token is submitted
- **THEN** no preferences change
#### Scenario: Suppressed recipient
- **WHEN** a recipient unsubscribes after acceptance
- **THEN** pending mail is suppressed, fresh submissions are forbidden and identical replays retain their receipt
#### Scenario: Storage failure
- **WHEN** suppression cannot be checked
- **THEN** no email is submitted to a provider
