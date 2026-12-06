# Verification — standalone identity email

## Relay360 ownership and unchanged running services
All Relay360 changes are on local main. The standalone production base contains only PostgreSQL and the sending API with its embedded dispatcher. The explicit local overlay adds Mailpit. Existing SaaS web/API/PostgreSQL/SMTP and dedicated identity services were not stopped or reconfigured by this change. No user browser tab was touched. Private keys, capture contents and fixture logs stay ignored and excluded from the Docker context.

## Configuration and image checks
- Six Python configuration tests pass: exact tenant/sender/live policy, secret-file handling and URL escaping, authenticated mandatory TLS, no inherited OIDC/dashboard trust, malformed/absent/short keys, unverified/mismatched/fixture sender denial, explicit local capture, implicit TLS support and invalid-encoding redaction.
- Production Compose validation passes with isolated dummy files/settings: only DB/API, no published port, no capture/default credentials, required exact sender/operator attestation and authenticated TLS SMTP. This validates the shape and startup contract, not real DNS/provider verification or inbox delivery.
- Sending-target release Docker image built; the API runs as UID 65532 after private root bootstrap. Its API key is absent from container Config.Env and message bodies/keys are absent from captured service logs. Health checks load private configuration to probe both API listener and durable database.
- The default Docker target remains the normal unprivileged Rust API, without the sending bootstrap. No Rust sources or dependencies changed; no new cargo fmt/clippy/workspace-test claim is made for this infrastructure slice. The existing release binary is compiled in the Docker build.
- Ruff formatting/lint and Python syntax checks pass for all six new setup/validation/verification scripts.

## Actual standalone queue/SMTP checks
`python3 scripts/verify_sending.py` passes against fresh, randomly named Docker API/PostgreSQL/Mailpit stacks. Invalid/missing service keys are rejected; wrong sender is denied. Identical request/key replay returns the same durable 202 queued receipt; changed body/key conflict is 409. Exactly one email is captured for the logical first message. API restart preserves acceptance/receipt and dispatch remains functional with no Auth360/dashboard process or service. Only disposable fixture volumes/networks/containers are removed.

The verifier uses private state under the project (Colima cannot bind the OS temporary folder) and explicit unused small subnets because Docker's default pools are exhausted. Container ephemeral ports are rediscovered after restart. Recovery fixes were retested; no unrelated Docker networks were pruned.

## Cross-project real Auth360 check
`python3 scripts/verify_auth360_sending.py --fixture <private fixture.json> --auth360-source /private/tmp/auth360-relay360-email --auth360-binary /Users/akshaypc/Developer/auth360/target/debug/customer-identity-api` passes with the separately owned feature binary and a fresh disposable Auth360 PostgreSQL container. Auth360 uses `CUSTOMER_MAIL_TRANSPORT=relay360`, the scoped file key and trusted hosted-UI settings; all CUSTOMER_SMTP settings are absent. Relay360 API/dispatcher/queue and capture are actual Docker services; no Relay360 web service exists in this fixture.

Real signup mail was captured and its activation proof consumed. A proxy deliberately lost the first committed 202 response. Auth360 retried the exact body/key, Relay returned the same receipt, one email was captured and Auth360 acknowledged the durable handoff. Real recovery mail and recovery completion passed. Injected 503s kept encrypted pending work and sent nothing through a fallback; capture resumed after recovery. The isolated Auth360 process and proxy were then stopped, and valid-key sending/dispatch plus invalid-key denial still passed. Neither identity nor Relay service logs contained the service key, password or consumed challenge tokens. The test does not print links/tokens. The disposable Auth360 DB/process are removed after each run.

The owning Auth360 chat retains responsibility for its feature branch, package/configuration tests and the audit/rollout of additional Auth360 mail producers. These source changes are not folded into the Relay360 main commit.

## External steps not performed
No production deployment, push or real-recipient send occurred. A concrete authorized host/private API endpoint, real authenticated SMTP credentials, verified sender/domain/DNS/provider records and an explicitly approved recipient are still required for a real-inbox smoke. SMTP acceptance/submitted is not inbox delivery. TLS certificate validation remains mandatory; current SMTP uses public CA roots. Provider outcome reconciliation/bounces and service-key self-service rotation remain unavailable and are documented.

The retained cross-project sending fixture was removed after the Auth360 owner finished with it. Private logs remain ignored. The Auth360 owner's separate active regression database was not touched. Existing local SaaS and identity services were healthy after cleanup.
