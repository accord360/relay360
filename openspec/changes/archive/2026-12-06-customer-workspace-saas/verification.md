# SaaS verification — 2026-12-06

Baseline: `c250fd47435df58785d25bab7377f9594d40b034`, on the saved local main checkout. The draft-preview chat completed before staging or editing. Existing staged, unstaged and untracked project work was checkpointed; ignored environment files and generated caches were excluded. No push was performed.

## Rust and durable authority

Passed `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings` and `cargo test --workspace --locked`.

Also passed the explicitly ignored durable integration suite against a separate disposable PostgreSQL container on loopback port 55439: 18 delivery tests, five persistence tests and four workspace tests (27 total). Every test uses a unique schema; a pre-existing timestamp collision in the fixture naming helper was fixed with an atomic sequence.

Workspace tests prove issuer/subject identity binding, same-email isolation, role restrictions, nonmember rejection, email-bound one-use invitations, multiple memberships, removal, immediate key revocation, durable restart and owner preservation. Invalid inputs and forged gateway credentials are rejected. Live sender tests prove that verification is required at acceptance and that losing verification suppresses an already queued message before SMTP I/O. Expired proof and sender mismatch fail closed. Branded saved-template snapshots survive settings changes and idempotent replay. Public branded preview validates untrusted branding without a key or tenant-storage lookup.

## Dashboard host and UI

Passed web type/build checks using an isolated output directory at `/tmp/relay360-saas-dist`. Existing served `apps/web/dist` was preserved.

Passed 11 Node server tests covering ID-token signature/claims, browser-bound one-use transactions, opaque cookies, CSRF rejection, upstream revocation, private-server DNS rejection, authoritative exact-owner TXT parsing, and existing proxy/key/preview restrictions. DNS success/failure tests use controlled resolver/query seams; no customer domain or public DNS record was changed.

Passed all 11 existing Playwright UI tests, including mobile layout, theme switching, shared accessible tabs, draft preservation, unsaved rendering, HTML isolation, delayed-response protection and key handling. Accord360 UI 0.2.0 was consumed through the existing versioned importer; provenance and lockfile were updated. No themes or reusable controls were copied into Relay360.

## Real independent identity journey

Built the actual Auth360 Customer Identity API from the read-only source checkout with a separate `/tmp` target directory. Used the existing hosted UI build through its temporary runtime materialization mechanism. `scripts/verify_saas.py` created independent disposable identity and Relay360 databases, independent random keys, a dedicated `Relay360 customers` directory, confidential code-only PKCE client and a loopback SMTP capture endpoint.

The real browser journey passed hosted signup, captured email verification, hosted password sign-in and consent, Relay360 callback/session, workspace onboarding and selection, branding settings, owned-domain TXT instructions, saved templates, branded unsaved preview, scoped programmatic key access, cross-workspace rejection, workspace template isolation, key revocation, draft restoration, shared dark theme and sign-out. The customer was confirmed in the dedicated upstream directory.

After that journey, the verifier stopped only its own temporary Relay360 API and web processes. Auth360 still captured a recovery email through its independent SMTP transport. This proves the recovery delivery path does not depend on Relay360 availability. All messages used fixture `.test` recipients and local capture; no live mail was sent.

## Configuration and scope

The independent identity Compose file and the SaaS overlay both pass `docker compose ... config --quiet`. They were configuration-validated; the full identity Docker images were not built or deployed in this task. Native isolated verification exercised the actual identity API, hosted UI and Relay360 processes instead. All nine available OpenSpec changes pass strict validation.

Customer authentication remains opt-in. Production activation needs dedicated HTTPS identity/dashboard origins, production Auth360 signing custody, independent TLS SMTP, registered client/callback, gateway/client secrets, durable storage, private networking and operator-provisioned sender policy. A real customer must publish its DNS TXT proof and provider-specific SPF/DKIM/DMARC records. No real domain was verified in this task.

Dashboard sessions are process-local with one-hour maximum/access-token lifetime and 30-minute idle expiry; restarts require sign-in and multiple hosts need sticky routing. DNS ownership evidence expires after seven days; authoritative lookups currently support public IPv4 nameservers and direct TXT records. Owner transfer, delivery history, bounce handling, campaign automation, billing and external deployment remain outside scope. See `docs/SAAS.md` for exact setup and limits.

## Docker runtime packaging and local recovery

A user-triggered local rebuild exposed a packaging defect: the web runtime image copied only `index.mjs` and `proxy.mjs`, so importing the new `auth.mjs` failed and the container restarted. The Dockerfile now includes the entire server directory, including the transitive DNS module. The build context excludes private identity state, browser traces/reports, prebuilt web output and Python caches.

`scripts/verify_web_image.py` built the image and passed default and configured-SaaS startup checks in separate temporary containers without source mounts. Both served health, session and template-page requests, and both imported the authentication and DNS modules. The packaged authentication/DNS unit suite also passed on the image's Node 24 runtime.

After explicit user authorization to recover the failed service, only the existing `relay360-web-1` container was rebuilt/recreated. It is healthy, serves `/templates`, and returns a correct key-free unsaved draft preview through the actual API. API, database and SMTP container IDs were checked before and after and remained unchanged; all are healthy. No volumes were removed or changed. Sign-in remains disabled on this existing stack until the dedicated identity settings are supplied. The independent identity Docker stack itself was not deployed.

## Archive reconciliation
Older preview/proxy/tab/identity-delivery wording was reconciled with the implemented, verified workspace-session and independent-sender behavior before canonical sync. Existing scenario coverage is retained; no runtime behavior changed during reconciliation.
