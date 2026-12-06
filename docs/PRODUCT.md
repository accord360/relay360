# Relay360 product scope

Relay360 serves owned applications including Agent360 and Op360, and supports opt-in customer SaaS workspaces. Its normal job is to accept internal application email requests, queue them durably and submit them through owned Postfix/SMTP without a per-email API provider dependency.

## Current email path

- Authenticated tenant-scoped message submission and status lookup, safe idempotent receipts and the typed Rust SDK.
- Durable PostgreSQL queue with an in-process dispatcher, policy rechecks and conservative handling of uncertain provider acceptance.
- Transactional plain-text and HTML SMTP email; the local Compose setup proves real Postfix mailbox delivery with fixture addresses.
- Existing Relay360 console for composition and lookup; caller keys remain in tab memory.
- Simulation remains a safe default and does not deliver recipient mail. Public-domain/OVH delivery is a separate operator deployment task.

SMTP currently does not render provider templates or implement promotional unsubscribe handling. Existing email template/promotional mappings and SendGrid code are legacy explicit policy choices; they are not the normal SMTP setup.

## Customer SaaS workspaces

A dedicated, independently deployable Auth360 Customer Identity API and hosted UI handle signup, verification, sign-in and recovery. Relay360 stores issuer/subject users, multiple workspaces per user and owner/admin/editor/viewer memberships. Customer sessions use server-held tokens and opaque cookies; backend checks enforce tenant isolation. Programmatic API keys remain separate and tenant-scoped.

Workspace settings manage team invitations, revocable keys, reusable branding and customer-owned domain TXT verification. Live workspace sends require an operator-provisioned sender matching the default sender and current domain verification. The dashboard uses shared Accord360 UI themes/tabs and previews unsaved drafts without a sending key. See [customer setup and limits](SAAS.md). Default Compose remains simulation; customer sign-in must be configured explicitly.

Delivery history, bounce processing and marketing/campaign automation are outside this implementation.

## Retained phone options

SMS/Twilio and WhatsApp/Gupshup code remain intact, behind independent operator opt-ins. Both default off at API admission, runtime and gateway boundaries. Disabled channels need no provider credentials and have no compose controls in the default console. Relay360 is not being developed as a WhatsApp template platform. Our applications may choose direct external providers outside Relay360 instead.

Existing sender policies, receipts and historical channel data remain stored. Migration 2 holds pre-upgrade phone jobs even after enablement. Phone work accepted under explicit opt-in becomes Suppressed if its gate is later disabled. Enabling a flag never bulk-releases historical work; see [delivery rules](DELIVERY.md#phone-channels-default-off).

## Limits and planned work

A separate worker process, verified delivery callbacks and automatic reconciliation remain planned. Submitted means server/provider acceptance, not public mailbox delivery. No public delivery, external deployment or paid account provisioning is performed by the local fixture setup.
