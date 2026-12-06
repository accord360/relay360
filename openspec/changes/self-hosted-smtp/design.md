# Design

## Context
The existing configured gateway reloads policy from PostgreSQL on every gate and dispatches through the in-process durable dispatcher. See proposal.md for motivation.

## Goals / Non-Goals
Goals: Add SMTP as an outgoing adapter; prove receipt in a Postfix local mailbox using fixture addresses.
Non-goals: Public delivery, DNS, DKIM, inbound API callbacks, SMTP templates or promotional unsubscribe machinery.

## Decisions
- Use lettre for MIME, SMTP framing, dot stuffing and TLS rather than handwritten SMTP.
- Require STARTTLS by default, allow implicit TLS, and require explicit `none` for isolated plaintext. Optional credential environment references must be paired and cannot use plaintext.
- Allow only transactional text/HTML for SMTP, retaining sender verification and existing tenant/idempotency gates.
- Treat a positive final SMTP response as Submitted, an explicit permanent rejection as Failed, and timeout/disconnect/temporary errors as DeliveryUnknown with no automatic retry. SMTP acceptance does not establish mailbox delivery.
- Use profiles in the main Compose file with shared API/database/dashboard services. Both smtp and full include Postfix; profile choice does not select delivery mode. Full retains simulation by default. Root .env is the sole user-facing Compose environment source for both profiles; safe defaults simulate, while explicit root delivery/policy/label settings select restricted Local SMTP. Existing API/database credentials are retained. Use an isolated project for verification. Postfix accepts only its fixture domain, disables outbound transports, and has no host SMTP port. An internal MTA network blocks mail-server public egress; a separate API/console bridge provides loopback host access. A capture-only SMTP service would not prove the MTA path.

## Risks / Trade-offs
- SMTP has no idempotent replay → preserve unknown outcomes without retry; include deterministic message/attempt headers for investigation.
- Local plaintext is unsuitable for public deployment → explicit configuration and isolated network; TLS defaults for other mappings.
- Existing uncommitted work → additive files and narrow provider changes; keep existing services and volumes untouched.

## Migration Plan
Opt in with the main Compose file’s smtp/full profile and explicit local fixture settings. Stop that project to roll back; no existing database or policy migration is needed.
