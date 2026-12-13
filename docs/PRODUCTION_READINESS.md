# Production readiness review — 9 December 2026

## Baseline and scope

The isolated checkout started clean at `861f00b` (the local main branch was one commit ahead of `origin/main` at `87e1a98`). That unpushed dashboard identity preparation is included in `codex/production-readiness`; it was not replaced by the remote baseline. The original Relay360 checkout and the infrastructure checkout were clean when inspected. This work changes Relay360 repository files only.

Reviewed the implemented Node sign-in/session routes, shared-identity preparer/overlay, independent sending bootstrap/Compose stack, accepted specs, and the local infrastructure handoff in `accord360-infra/docs/relay360.md`. Infrastructure notes are historical repository evidence, not a new live-state verification. No production discovery, cluster, DNS, SMTP or inbox was contacted for these checks.

## Improvements

- Same-origin `POST /auth/logout` now removes the local session and expires its cookie before any identity request. Outage, revoked-token, expired-session and repeated logout cases succeed. Missing/different Origin is still denied without removing authority. Other protected routes retain introspection, verified UserInfo and workspace authorization. Access-token revocation remains best effort and does not perform global SSO logout.
- Sending private files now reject whitespace-only values, NUL and other ASCII controls, including raw CR that text newline normalization previously concealed. UTF-8 credentials with valid punctuation are preserved, allowing one terminal LF. Failures use the existing sanitized startup/validator messages before process execution.
- Added real deployment-validator CLI coverage with fixture files and an entrypoint subprocess regression. CI now runs these checks and the existing offline identity preparation/Compose tests. Packaged web smoke also exercises stale/missing-session logout through the regular server entry point.

## Verification

| Check | Result |
| --- | --- |
| `npm --prefix apps/web test` | 15 server tests passed, including HTTPS code/callback/cookies, audience rejection, logout failure cases, proxy restrictions and frontend guards |
| `npm --prefix apps/web run build` | Type checking and production build passed; existing 551 kB bundle-size advisory remains |
| `npm --prefix apps/web run test:e2e -- tests/ui.spec.ts` | 16 browser tests passed |
| `python3 scripts/test_sending_config.py` | 9 tests passed, including the real startup rejection path |
| `python3 scripts/test_sending_deployment.py` | CLI success plus six malformed-credential rejection cases passed; Compose config only, no daemon/SMTP connection |
| `python3 scripts/test_dashboard_identity.py` | 6 offline preparation/Compose tests passed |
| `python3 scripts/test_release_images.py` | 4 release-boundary tests passed |
| `python3 scripts/verify_web_image.py --image relay360-readiness-web:ce88` | Fresh image built; default and configured disposable containers served health/session/guarded routes; configured logout expired its cookie without identity connectivity |
| `SENDING_IMAGE=relay360-readiness-sending:ce88 python3 scripts/verify_sending.py` | Fresh image built; disposable API/PostgreSQL/Mailpit verified invalid-key denial, sender isolation, durable acceptance/replay/conflict rejection, capture SMTP and restart persistence; logs excluded key/body canaries |
| `openspec validate --all --strict --no-interactive` | All 16 accepted-spec/change items passed |
| `git diff --check` | Passed |

The new regression tests were first observed failing on the prior logout and secret validation behavior, then passed after the fixes. Disposable sending containers/network/volume and web containers were removed. Separately tagged local images and ignored fixture/build files remain for review; existing services were not targeted.

Identity responses in the server tests are cryptographically signed fixtures. This review did not repeat a full real Auth360 hosted-browser journey, the cross-project signup/recovery outage test, authenticated remote TLS SMTP, or inbox delivery. No Rust files/contracts changed, so the full Rust suite was not rerun; the sending container build compiled the locked API and its smoke exercised the actual HTTP/dispatcher/storage path. CI workflow changes were exercised through their individual commands locally, not a hosted Actions run.

## Dashboard rollout gates

1. Obtain the confirmed full Customer Identity issuer and owner-verified discovery, plus the actual Relay360 dashboard HTTPS origin. `https://auth.accord360cloud.com` is a selected login host, not proof of an issuer. Infrastructure example host layouts do not resolve those missing inputs.
2. Register a distinct Relay360 code/PKCE client with the exact callback and return allowlists. Supply its client ID/private secret and the platform client ID for comparison. Confirm discovery endpoints, verified-email scopes and client authentication match the runtime contract.
3. Supply the matching private gateway credential and API configuration, HTTPS ingress, private API/database connectivity, persistence/backups and reviewed image pins. Session/transaction state remains process-local: use one dashboard host or sticky routing; restarts sign users out.
4. Authorize registration/deployment and a shared-service browser acceptance check separately. If replacing an existing issuer, approve an explicit identity/workspace migration; do not merge accounts by email.

## Independent sending rollout gates

The infrastructure handoff goes beyond the older Relay360 guide: it records a controlled sender/MTA start, a single approved activation that ended in `delivery_unknown` after a temporary signing-filter rejection, and a subsequently published/pinned Postfix signing repair. It also records a general `/v1/messages` submission hold. This review does not establish whether those revisions are currently running or whether the hold has changed.

Before any new production action, the infrastructure owner must confirm the actual image revisions/health, submission hold, durable outboxes, existing unknown outcome and backup/restore readiness. Preserve that unknown job; do not reset it or submit a replacement to compensate for uncertainty. General cutover additionally needs a working receiving/bounce route and its operational ownership, as documented by the infrastructure project; a planned receiver is not evidence of an active route.

Any deployment or external smoke needs explicit authorization for the concrete private endpoint/infrastructure, existing private API/SMTP/database credentials, verified exact sender/domain and authenticated TLS SMTP settings. A new inbox test requires an explicitly approved recipient and one stable logical job/key. Correlate API receipt, SMTP acceptance/provider evidence and authorized inbox confirmation. `202 queued`, `submitted`, a captured fixture message and an Auth360 outbox handoff do not prove public inbox delivery.

This task authorized no production deployment, live configuration/secret creation, traffic cutover or external email. Those actions were not performed. Customer sign-in credentials and independent sending credentials remain separate.

## Customer UI follow-up

The later local internationalization/time-zone refinement preserves the readiness fixes above. See [Localization](LOCALIZATION.md) and `openspec/changes/archive/2026-12-10-add-customer-ui-localization/verification.md` for the surface inventory, new tests and specific translation boundaries. English remains the default; the only additional locale is a test pseudolocale. This follow-up does not activate production sign-in, sending or traffic.

## Combined local-main checkpoint — 10 December 2026

The transferred readiness and localization work is now combined with the published @accord360/ui 0.5.0 migration in the saved local main checkout. Quick rechecks passed: 20 server/locale tests plus the catalog audit, TypeScript/Vite build, 9 sending-configuration tests, deployment-validator success and six rejection subcases, 6 dashboard-configuration tests, 4 release-boundary tests, workflow lint and strict OpenSpec validation. The immediately preceding combined-state verification also passed 28 browser tests, authenticated fresh-cache GitHub Packages installation and secret-mounted Docker default/SaaS runtime checks. The current approximately 598 kB JS bundle retains the size advisory. Hosted Actions has not run for these unpushed changes; no deployment or live email was performed. Private npm login, environment credentials, fixture state, caches and generated builds remain excluded from the project commit.
