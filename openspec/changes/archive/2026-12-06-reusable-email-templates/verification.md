# Verification — 2026-12-05

## OpenSpec setup

The saved checkout already had the official OpenSpec CLI 2.1.1 on PATH at `/Users/akshaypc/.vite-plus/bin/openspec`. Version, project context, listing, change creation, artifact instructions, apply instructions and strict validation all worked; installation was unnecessary. Created `reusable-email-templates` before implementation using the existing spec-driven schema. The user explicitly authorized proposal followed by implementation. The change remains active for review; it has not been synced or archived.

## Rust and HTTP

- `cargo fmt --all -- --check`: passed.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: passed.
- `cargo test --workspace --locked`: passed (22 tests; 23 database integration cases skipped here and executed separately below).
- New renderer cases cover text/HTML escaping, link escaping and protocols, actual HTML attribute context (including misleading href text inside another attribute), unsupported HTML/syntax, exact values, bounds and subject CR/LF.
- HTTP coverage verifies authenticated tenant listing, saving, draft preview, cross-tenant not-found, missing auth, edits/replays, changed-value conflicts and invalid templates.
- Acceptance coverage verifies original request identity, immutable content, edits affecting new sends, replay during template-store outage and acceptance after recovery without a partial receipt.

## Durable PostgreSQL and SMTP

Started disposable PostgreSQL 17 and the checked-in Postfix fixture under the separate `relay360-template-fixture` Compose project; the final run used `apps/api/tests/fixtures/email-template-compose.yml`.

- `cargo test -p relay360-api --test delivery --test persistence --locked -- --ignored`: all 23 passed against the disposable database (18 delivery, 5 persistence). All provider endpoints in this suite are local fixtures.
- New durable template case verifies tenant isolation, template persistence after reopening storage, replay/concurrent replay after edits, one dispatch job, original rendered subject/body over SMTP, and changed-value conflict.
- `scripts/verify_email_templates.py`: passed with the real local Postfix fixture. Preview -> save -> API restart -> restored template -> acceptance -> template edit -> unchanged receipt -> durable SMTP dispatch -> exactly one matching local mailbox message. Subject, HTML MIME type, escaped values, confirmation URL and full rendered body were verified. SMTP trailing line endings are normalized for mailbox comparison.
- Script verifies fixture port mappings and Postfix's disabled outbound/relay transports. It uses a fresh schema per run, stops its API process and removes its schema. Disposable containers and data were removed afterward.
- No external email was sent. The saved running Relay360 stack and its database were left untouched.

## Dashboard

- `npm run build --prefix apps/web`: passed (TypeScript and production build).
- `npm test --prefix apps/web`: all 6 proxy tests passed, including template route allowlisting, caller-key forwarding, same-origin writes, 204 responses and no send-key requirement for template management.
- `npm run test:e2e --prefix apps/web`: 9 passed; 1 existing full-stack browser case skipped because its explicit integration environment was not configured.
- New browser flow verifies creating, previewing sandboxed HTML, saving, selecting, editing, invalid example JSON feedback, and no message sends. Existing composition, retries, default-off phone channels, session clearing, desktop/mobile and theme cases passed.
- Inspected the rendered editor preview screenshot.

## OpenSpec validation

`openspec validate --all --strict --no-interactive`: all 6 active changes passed. `git diff --check` passed.

## Limits and compatibility

- Saved templates are transactional only, using a deliberately restricted interpolation and HTML-fragment grammar. No loops, expressions, raw HTML substitutions, deletion or revision history.
- Saves are last writer wins. Memory mode is process-local; PostgreSQL persists templates and accepted render snapshots.
- Existing caller keys authorize editing; no separate editor role was introduced. Static HTML is trusted caller-authored content. Preview is sandboxed and blocks external resources; production dashboard content policy can also restrict inline styling. It does not promise identical rendering across email clients.
- Raw text/HTML and explicitly configured legacy provider templates retain their paths. SMS/WhatsApp flags and templates were not changed.
- No new dependencies, environment settings, deployment or external send were needed. Existing user modifications were preserved.
