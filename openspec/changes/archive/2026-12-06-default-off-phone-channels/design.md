# Design

## Context
The configured adapter supplies the application/runtime policy and repeats checks inside the gateway. Current defaults include phone fixture senders and require their credentials in live mode. The dashboard declares deployment configuration via its same-origin config endpoint.

## Goals / Non-Goals
Goals: Consistent default-off enforcement, SMTP-first local configuration, preserved phone implementation and data.
Non-goals: Public delivery, account provisioning, new email template/promotional behavior, removal of integration code, automatic release/reconciliation of historical work.

## Decisions
- Parse independent RELAY360_ENABLE_SMS and RELAY360_ENABLE_WHATSAPP booleans at bootstrap, default false; reject malformed values. Apply gates in native policy and configured acceptance, runtime policy and gateway. Disabled mappings do not resolve credentials.
- Add phone_opt_in to persisted jobs, default false for existing rows. New phone acceptances carry true after application opt-in checks. Claim skips historical phone rows without the marker, so enabling a channel cannot release unreviewed pre-upgrade work. Existing email jobs and historical lookups remain available. Newly accepted phone work that encounters disabled policy becomes Suppressed via the existing runtime behavior, without retry on re-enable.
- Retain the HTTP/SDK channel shapes for compatibility; document 403 default-off behavior. Dashboard hides unavailable channels, fails closed if availability is absent, and guards stale drafts. UI settings are not authorization.
- Make the simulation fixture SMTP/email-only; preserve old provider policy records without reimport or deletion. Explicitly enabled legacy integration tests use fixture endpoints only.

## Risks / Trade-offs
- UI/API settings can drift in custom deployments → enforce API gates independently; Compose passes the same flags to both.
- Old phone jobs remain queued but held → document inspection/reconciliation before a deliberate new submission; no bulk release path.
- Existing live policy contains phone secrets → skip resolution for disabled channels while retaining stored policy.

## Migration Plan
Additive schema migration runs at normal startup; back up existing databases normally. Root flags default false. Rebuild/restart is required to apply saved code/config to an already-running API; do not restart the user's stack as part of isolated verification.
