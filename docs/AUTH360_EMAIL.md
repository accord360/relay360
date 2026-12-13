# Standalone Relay360 sending for Auth360

Auth360 calls the Dockerized Relay360 **sending API**, not the SaaS dashboard. The API includes the embedded dispatcher and owns durable PostgreSQL storage. Its dedicated `auth360-identity` service key is checked locally; no OIDC, Auth360 callback, dashboard, or browser session is involved in authentication, acceptance or dispatch. All Auth360 transactional mail paths can use the same exact sender `identity-email`; the Auth360 owning project configures the individual producers. No marketing/campaign automation is added.

## Local capture setup

Run from the Relay360 repository root:

```sh
python3 scripts/initialize_sending.py
docker compose --env-file infra/sending/.local/compose.env -f infra/sending/compose.yml -f infra/sending/compose.local.yml up --build -d --wait
```

This separate `relay360-sending` project starts only API, PostgreSQL and Mailpit. It does not recreate the existing Relay360 SaaS or identity projects. API: `http://localhost:8109`; capture inbox: `http://localhost:8125`. Both published ports bind loopback. Change `SENDING_API_PORT` / `SENDING_CAPTURE_PORT` if necessary. SMTP never forwards externally. The initializer refuses to replace any existing files and writes random local API/database secrets with private permissions under ignored `.local/`. Do not use its fixture sender or empty SMTP credential files for deployment.

Auth360's feature branch owns the client transport. Customer Identity configuration is:

```dotenv
CUSTOMER_MAIL_TRANSPORT=relay360
CUSTOMER_RELAY360_ENDPOINT=http://localhost:8109
CUSTOMER_RELAY360_SENDER_ID=identity-email
CUSTOMER_RELAY360_SERVICE_KEY_FILE=/absolute/private/copy-of-service-key
CUSTOMER_ENVIRONMENT=local
```

Copy the service key privately from `.local/service-key`, never through chat/logs or source control. The file must be readable only by the Auth360 service account. Retain Auth360's distinct challenge/encryption/session keys and trusted hosted-UI origin/base path; omit `CUSTOMER_SMTP_*` in Relay360 mode. For Auth360 containers, connect to the sending project's private network and use `http://sending-api:8080` in local mode rather than container `localhost`. A deliberate external-network attachment is sufficient: no `depends_on` or dependency back to identity belongs in Relay360. Additional Auth360 platform/provisioning mail settings are owned and documented in that feature branch; every active producer must explicitly select Relay360, with no error fallback directly to SMTP in the new configuration. Existing separately configured SMTP installations remain supported by Auth360.

Both local and deployment use the same transactional POST, durable receipt, dispatcher and SMTP adapter. Local explicitly permits plaintext capture SMTP; deployment requires authenticated mandatory TLS.

## Deployment setup

The base `infra/sending/compose.yml` is the deployment configuration. It contains **only API and durable PostgreSQL**, no capture, identity or web service, and no published host ports or default credentials. The API has a private container endpoint; connect the Auth360 workload over a trusted private network, or provide a private HTTPS ingress/reverse proxy with certificate validation. Never publish the raw port publicly. Do not weaken Auth360's HTTPS requirement outside its explicit local mode. Terminate TLS at the private ingress where required; the Axum container itself listens on HTTP within the trusted network.

1. Choose the deployment host/network, SMTP provider, exact sender mailbox and domain. At the authoritative DNS host, configure the provider's actual SPF and DKIM instructions plus DMARC. Verify domain and exact sender with the provider; domain shopping/registration is not part of this setup. `SENDING_SENDER_VERIFIED=true` is an explicit **operator attestation**, not an automated DNS/provider check. Do not set it before verification.
2. Create a private state directory outside the repository, mode 0700. Provision four mode-0600 files through secret management: `service-key` (random URL-safe token, at least 32 characters), `postgres-password` (at least 24 characters), `smtp-username`, `smtp-password`. Use a dedicated key and database; do not reuse dashboard/OIDC credentials. The container bootstrap reads files, generates a policy without credentials, and drops to UID/GID 65532 before starting Axum. Runtime secrets never enter image layers or Compose environment values. Docker administrators can inspect containers/processes and must be trusted.
3. Copy `infra/sending/.env.example` to a private deployment environment file. Set the absolute state directory, real SMTP hostname/port, `starttls` (typically 587) or `implicit` (typically 465), the exact sender, its verified domain and attestation. No fixture `.test` domain, plaintext SMTP, missing/empty credentials or malformed service key is accepted in production. Certificate verification is mandatory; there is no insecure TLS bypass. The current adapter uses standard public CA roots: use a publicly trusted SMTP certificate.
4. Validate before starting:

```sh
python3 scripts/validate_sending_deployment.py --env-file /private/sending/deployment.env
docker compose --env-file /private/sending/deployment.env -f infra/sending/compose.yml config --quiet
docker compose --env-file /private/sending/deployment.env -f infra/sending/compose.yml up --build -d --wait
```

Validation reads private files without printing values. It checks the deployment shape and startup policy, not DNS ownership, SMTP credentials with the provider, network reachability or inbox delivery. Pin the built `SENDING_IMAGE` to your reviewed release in deployment. Back up the durable volume and its original secrets; never use `down --volumes` for a real installation. The API key/tenant identity and policy are pinned in the database: silently replacing a key, sender or database password is not a rotation mechanism. Use a coordinated operator migration/policy import and database password rotation; service-key rotation is not exposed as a self-service operation in this release.

Private credential files must contain UTF-8 text with no ASCII control characters (including NUL, CR, tabs and DEL); one terminal LF is allowed. Whitespace-only files are rejected. Valid punctuation and surrounding spaces in a nonblank password are preserved, never silently trimmed. Startup and offline validation reject malformed files with sanitized errors before launching the API.

The generated policy grants one operator-owned tenant one verified SMTP sender and no phone workflows. SMTP supports transactional text/HTML; unsupported promotional sends fail closed. This dedicated internal operator policy is distinct from customer workspace DNS verification. Auth360 cannot choose another sender address, tenant or provider in the message payload. Restrict database/backups and encrypt disks: queued identity-email bodies contain short-lived sensitive links; Relay360's existing durable payload storage is not application-encrypted. Do not log bodies, links, Authorization headers or private environment files at an ingress.

## Submission contract and retry boundary

Call `POST /v1/messages`, not `/api/v1/messages` (the latter is a dashboard proxy). Supply `Authorization: Bearer <service-key>`, `Content-Type: application/json` and a stable `Idempotency-Key` for each logical durable Auth360 job. Keys are 1–128 visible ASCII characters without spaces. Namespace distinct producer/outbox jobs where appropriate. The caller has no need for Auth360 bearer tokens or dashboard cookies.

```json
{
  "channel": "email",
  "sender_id": "identity-email",
  "to": "approved-recipient@example.com",
  "purpose": "transactional",
  "subject": "Complete your identity request",
  "content": {"type": "text", "body": "Auth360 renders the trusted single-use link here."}
}
```

HTTP 202 returns `{ "message_id": "...", "status": "queued" }` only after the receipt, normalized request and dispatch job are committed atomically. An identical payload/key replay returns the original receipt even after dispatch or restart. Changed content with the same key returns 409; a retry must not generate a new token, body, recipient or idempotency key. On a timeout, lost response or transient API failure, retain the same logical outbox job and retry within its bounded lifecycle. Do not claim successful handoff for an error or malformed acceptance. Auth360 remains responsible for challenge validity, encrypted pending content and safe retries. Once valid durable acceptance is acknowledged, dispatch belongs to Relay360; Auth360 must not submit another job to compensate for unknown provider delivery. No silent direct-SMTP fallback is configured.

`GET /v1/messages/{message_id}` requires the same tenant key. `queued` means accepted for work. `submitted` means SMTP/provider accepted the submission, **not** that a recipient received or read it. `delivery_unknown` is an uncertain provider outcome and must not be blindly resent; automatic delivery reconciliation/callbacks are not implemented. `failed`/`suppressed` are terminal dispositions under current policy. Inspect provider logs/authorized inbox for delivery; this release has no bounce or inbox-delivery confirmation.

## Local and deployment verification

```sh
python3 scripts/test_sending_config.py
python3 scripts/test_sending_deployment.py
python3 scripts/verify_sending.py
```

The verifier creates only a randomly named disposable Compose project, private state and explicit unused network subnet; it checks key denial, exact sender policy, durable queue acceptance, replay equality, conflict rejection, capture SMTP, restart persistence and no key/body in logs. It removes only its own containers/network/volume. `--keep` retains the fresh fixture and prints a **path**, not a key, for coordinated Auth360 signup/recovery testing. Private fixture metadata records API/capture endpoints and the exact Compose command. Remove only that fixture using its saved command plus `down --volumes --remove-orphans` after smoke testing. The user's current services and browser tabs are never targeted.

Use `python3 scripts/verify_auth360_sending.py --help` for the cross-project smoke against a built Auth360 feature checkout. It verifies captured signup and recovery through the same Docker sending API with no Relay360 web service, then stops only its isolated identity process and confirms sending still authenticates/dispatches. Additional audited Auth360 producers are verified by the owning Auth360 suite and recorded separately.

Before a real-inbox smoke, provide a concrete authorized deployment target/private endpoint, SMTP host/port/security and secret files, verified domain and exact sender, and an explicitly approved test recipient. Complete provider/DNS verification first. Submit one transactional test with one stable key, preserve the returned ID, look it up, and confirm the intended inbox/provider result without printing its link. Then repeat a real Auth360 verification/recovery journey. No external delivery has been authorized to a specific inbox in this conversation; deployment validation and local capture cannot establish real deliverability.

Verified local cross-project command (binary built by the owning Auth360 chat):

```sh
python3 scripts/verify_sending.py --keep
python3 scripts/verify_auth360_sending.py --fixture /absolute/private/fixture.json --auth360-source /private/tmp/auth360-relay360-email --auth360-binary /Users/akshaypc/Developer/auth360/target/debug/customer-identity-api
```

The cross-project test uses a fresh Auth360 PostgreSQL container and native feature binary, while Relay360 API/dispatcher, its durable database and capture SMTP are actual Docker services. It injects a dropped committed acceptance response and checks identical retries against one receipt/mail, injects a transient dependency outage and checks pending recovery, consumes the real signup/recovery proofs, and confirms dispatch with the isolated identity process stopped. Nothing is sent to external inboxes.
