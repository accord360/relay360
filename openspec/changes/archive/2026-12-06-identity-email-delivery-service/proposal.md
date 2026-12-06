# Independent identity email delivery

## Why
Auth360 needs transactional verification and recovery mail through Relay360 without depending on its dashboard or customer sign-in.

## What Changes
Provide a durable sending-only Docker stack, private scoped service-key configuration, authenticated TLS SMTP deployment and isolated local capture using the same transactional submission path. Add an optional Relay360 transport to Auth360 while preserving SMTP.

## Capabilities
### New Capabilities
- `identity-email-delivery`: Independent service-key submission, stable acceptance retries and operational local/deployment configurations.

## Impact
Sending infrastructure, Auth360 outbound adapter/configuration, tests and deployment documentation. User approved this architecture and implementation. No external deployment or unspecified recipient mail.
