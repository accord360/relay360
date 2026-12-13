# Design

## Context

See proposal.md for evidence and scope. Sessions and login transactions are process-local. Sending uses file-backed credentials and a separate bootstrap that drops privileges before exec.

## Goals / Non-Goals

Make local logout independent of identity health and reject malformed secrets at the existing configuration boundary. Do not add provider-wide logout, persistent sessions, key rotation, retries, new delivery states or production activation.

## Decisions

- Handle same-origin POST logout before sessionFor. Read and remove only the opaque cookie's local session, expire the cookie, then attempt existing token revocation if a session existed. Do not call introspection/UserInfo for logout. Protected requests keep all existing checks. Return success even for missing sessions so a stale browser cookie can always be removed.
- Keep existing best-effort revocation endpoint and timeout; changing discovery/revocation contracts is outside this fix. Local authority is removed before any network work.
- At the shared secret-file reader reject whitespace-only values and ASCII controls including NUL/DEL after removing one terminal newline. Preserve punctuation and nonblank whitespace-containing passwords rather than silently stripping credentials. Existing unreadable/invalid encoding errors remain sanitized.
- Test the actual offline validator CLI through Compose config with fixture files; it must return a sanitized failure and no traceback for malformed secrets. It never starts services or connects to SMTP.

## Risks / Trade-offs

- Provider revocation can fail or time out: local session removal remains effective; shared SSO still exists as documented.
- Previously accepted control-containing credentials are rejected: replace malformed private files through the operator's existing secret process before upgrade.
- Local capture cannot establish public inbox delivery: retain the explicit production approval and input gates.

## Migration Plan

No data migration. Ship through normal reviewed images after authorization; rollback by restoring prior images. This readiness task only changes repository files and disposable fixtures.
