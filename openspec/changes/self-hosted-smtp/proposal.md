# Proposal

## Why
Relay360 needs an email route through an operator-owned mail server, without SendGrid. A local Postfix mailbox proves the actual SMTP path before later OVH deployment.

## What Changes
- Add opt-in SMTP sender mappings for transactional plain text and HTML through the existing queue and gateway.
- Preserve conservative unknown-outcome handling, tenant policy, idempotency and simulation behavior.
- Add Postfix and a local mailbox to the main Compose file with smtp/full profiles, shared API/dashboard services and reproducible isolated verification.

## Capabilities
### New Capabilities
- `smtp-email`: Transactional email submission to an operator-configured SMTP server and isolated local mailbox verification.
### Modified Capabilities
None.

## Impact
Outgoing adapters gain lettre. No public request or response shape changes; SMTP template and promotional sends are rejected through existing policy errors. Existing Compose, WhatsApp and SMS remain unchanged. OVH/public DNS and Internet delivery are outside this milestone.
