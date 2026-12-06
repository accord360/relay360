# Proposal

## Why
Relay360 serves the owner's applications, including Agent360 and Op360, with owned SMTP email as its normal delivery path. Phone integrations should remain available only after explicit operator opt-in, preventing unintended sends and credential requirements.

## What Changes
- Default SMS and WhatsApp off at acceptance, dispatch and provider boundaries; retain integration code and historical data.
- Hold pre-upgrade phone jobs without automatic release after enabling a channel; suppress newer pending phone work when a gate is disabled.
- Default fixture policy to SMTP email and hide disabled channel compose workflows.
- Expose safe channel availability through the existing dashboard configuration and document opt-in/review steps.

## Capabilities
### New Capabilities
- `channel-availability`: Explicit opt-in for phone channels, queue safeguards and dashboard visibility.
### Modified Capabilities
None; accepted capability inventory is currently empty.

## Impact
Add environment gates and an additive PostgreSQL queue marker. Existing API request types and Rust SDK phone types remain; disabled sends return the existing 403 policy error. SMTP text/HTML remains supported; other email mappings remain explicit legacy policy choices, not the default. No public messages, data deletion or deployment.
