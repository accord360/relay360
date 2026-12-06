# Relay360 product scope

Relay360 serves the owner's applications, including Agent360 and Op360. Its normal job is to accept internal application email requests, queue them durably and submit them through owned Postfix/SMTP without a per-email API provider dependency.

## Current email path

- Authenticated tenant-scoped message submission and status lookup, safe idempotent receipts and the typed Rust SDK.
- Durable PostgreSQL queue with an in-process dispatcher, policy rechecks and conservative handling of uncertain provider acceptance.
- Transactional plain-text and HTML SMTP email; the local Compose setup proves real Postfix mailbox delivery with fixture addresses.
- Existing Relay360 console for composition and lookup; caller keys remain in tab memory.
- Simulation remains a safe default and does not deliver recipient mail. Public-domain/OVH delivery is a separate operator deployment task.

SMTP currently does not render provider templates or implement promotional unsubscribe handling. Existing email template/promotional mappings and SendGrid code are legacy explicit policy choices; they are not the normal SMTP setup.

## Retained phone options

SMS/Twilio and WhatsApp/Gupshup code remain intact, behind independent operator opt-ins. Both default off at API admission, runtime and gateway boundaries. Disabled channels need no provider credentials and have no compose controls in the default console. Relay360 is not being developed as a WhatsApp template platform. Our applications may choose direct external providers outside Relay360 instead.

Existing sender policies, receipts and historical channel data remain stored. Migration 2 holds pre-upgrade phone jobs even after enablement. Phone work accepted under explicit opt-in becomes Suppressed if its gate is later disabled. Enabling a flag never bulk-releases historical work; see [delivery rules](DELIVERY.md#phone-channels-default-off).

## Limits and planned work

A separate worker process, verified delivery callbacks and automatic reconciliation remain planned. Submitted means server/provider acceptance, not public mailbox delivery. No public delivery, external deployment or paid account provisioning is performed by the local fixture setup.
