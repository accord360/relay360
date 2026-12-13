# Delivery and Rust SDK

## What runs now

The existing `POST /v1/messages` and `GET /v1/messages/{messageId}` endpoints support direct HTTP and `relay360-sdk` callers. With delivery mode enabled, the API host runs a background dispatcher against PostgreSQL. It submits email using SendGrid Mail Send, WhatsApp Business templates using Gupshup, and SMS using Twilio Programmable Messaging. There is no customer signup or usage UI.

The recommended credential-free persistent local stack is `docker compose --profile full up --build -d`; see [Compose operation](COMPOSE.md). It uses explicit simulation and never contacts providers. Native development with no database/configuration variables remains an in-memory, queue-only API. It never contacts providers. Email uses `local-email`; native phone sender aliases are retained only behind explicit default-off channel gates.

| Path | Delivery mode behavior |
| --- | --- |
| Transactional email | Verified configured sender; text, HTML or mapped SendGrid dynamic template |
| Promotional email | Same Mail Send API, plus consent, suppression checks and ASM unsubscribe group; rendered bodies get a group unsubscribe link, mapped dynamic templates must already contain it |
| Transactional WhatsApp | Approved utility or authentication template; WhatsApp opt-in; explicit parameter ordering |
| Promotional WhatsApp | Approved marketing template; WhatsApp opt-in and promotional permission |
| SMS | Configured Twilio account and sender; E.164 recipient and text body |

WhatsApp purpose is derived from the configured approved template category; the existing public WhatsApp request shape is preserved. Utility templates must not be used to disguise marketing. The operator must confirm the actual provider approval/category, sender verification, and recipient opt-in before setting configuration flags. Relay360 does not create accounts or approve templates.

## Enable live provider dispatch

1. Copy `docs/delivery-config.example.json` to ignored `delivery.json` and replace the example identities with your existing provider configuration. Leave unused senders out. Set `verified: true` only for verified senders, and `approved: true` only for approved templates.
2. Export the credential environment variables referenced by that file. Secret values belong in the process environment or an ignored `.env` loaded by your shell; the application does not load `.env` automatically.
3. Set `RELAY360_DELIVERY_MODE=live`, `RELAY360_DATABASE_URL=postgresql://relay360:local-password@127.0.0.1:5432/relay360?sslmode=disable`, `RELAY360_DELIVERY_CONFIG=delivery.json`, and `RELAY360_API_KEY` before running `cargo run --locked -p relay360-api`. The database URL and initial policy seed path are required together. `RELAY360_TENANT` defaults to `local`; this host's API key resolves to that tenant. The durable store and provider mappings retain tenant isolation. Additional tenants can be composed with `ApiKeys` in a custom host; there is no tenant provisioning endpoint.

Each sender has a tenant, public sender alias, verification flag and provider mapping. Provider secrets use environment-variable references. The first durable startup stores the tenant/API-key fingerprint and validated policy in PostgreSQL. Subsequent startups require the same tenant/key and retain database policy even if the seed file changes. Startup rejects malformed configuration, duplicate sender aliases within a tenant, invalid addresses, and missing credentials. Credentials are required only for providers included in the file. The production host uses fixed HTTPS provider endpoints and disables redirects; endpoint overrides exist for local fixture tests only.

The example is deliberately disabled and contains no permission records. For an already consented promotional email recipient, add a record like this using their actual recorded permission:

```json
{"tenant":"local","channel":"email","recipient":"buyer@example.test","consented":true,"promotional":true,"suppressed":false}
```

WhatsApp uses a separate `channel: "whatsapp"` record with an E.164 phone number. Utility/authentication need `consented: true`; marketing also needs `promotional: true`. Suppression takes precedence over all matching consent records. Permissions are exact tenant/channel/recipient matches, not global grants. SMS has no promotional purpose in the existing API.

For the durable API host, import changes explicitly with `cargo run --locked -p relay360-api -- --import-policy delivery.json` with `RELAY360_DATABASE_URL` exported. Imported policy replaces the PostgreSQL record atomically and is reloaded at acceptance, before dispatch and inside the gateway. Restart does not reimport the seed. File-backed provider constructors used by fixtures/custom hosts still reload their file; replace it atomically in that workflow. Read or parse errors fail closed. Do not remap an accepted sender or template to another provider/account while work is queued; keep those identities stable for the database's lifetime. Changing credentials for the same integration is supported. Restrict filesystem access: both the policy file and database contain recipient information and message content.

## Provider setup requirements

**SendGrid:** provide a Mail Send API key and a verified sender/domain. Promotional mail requires an existing positive ASM group ID. Relay360 does not enable suppression bypasses. Use an active dynamic template (`d-...`) for template sends, with its subject set to `{{{subject}}}`; Relay360 injects the API subject as reserved dynamic data. Configure the exact additional parameter names. Promotional templates must include `<%asm_group_unsubscribe_raw_url%>` and set `has_unsubscribe_link: true`. Template content and approval are operator attestations, not remotely checked. Keep provider suppression management enabled; mirror unsubscribe events into local suppression policy while queued. This release does not ingest those events automatically. See [Mail Send](https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send), [dynamic subjects](https://help.twilio.com/articles/47339137536411-How-to-Create-a-Dynamic-Email-Subject-Line), and [ASM](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/suppressions).

**Gupshup:** use a live WhatsApp Business Platform application and registered source number, not the consumer WhatsApp application or a session/free-form send path. Map aliases to the approved provider template IDs and actual utility, authentication or marketing categories. `parameters` is an ordered list of public parameter names; it is not alphabetical order. For authentication configure exactly one code parameter; the adapter sends it twice for the body and OTP button, as [Gupshup requires](https://docs.gupshup.io/reference/sending-authentication-template). Supported templates are text templates, including authentication with OTP buttons; media, dynamic headers, URL-button parameters and flow templates need additional mapping support. Marketing eligibility, geography, quality limits and MM Lite onboarding/routing remain provider-side requirements. The gateway uses the documented Business [template endpoint](https://docs.gupshup.io/reference/sending-text-template). It does not enable MM Lite or switch products automatically. If the account requires dedicated MM Lite v3 routing, that endpoint needs a separate adapter; the current mapping uses the documented template product. See [MM Lite requirements](https://partner-docs.gupshup.io/docs/marketing-messages-lite-mm-lite-api).

**Twilio:** provide the account SID in configuration, auth token through its environment reference, and a provisioned SMS-capable E.164 sender. Configure any required destination-country registrations and permissions in the existing account. Trial accounts may require verified test destinations. Alphanumeric sender IDs and Messaging Service SIDs are not mapped in this release. See the [Messages resource](https://www.twilio.com/docs/messaging/api/message-resource).

## Delivery states and recovery

- `queued`: accepted into the configured store. The response remains the original queued receipt even on replay after dispatch.
- `submitted`: the provider accepted the request and supplied an identifier. This does **not** establish delivery to the recipient.
- `failed`: definite rejection, including rate limiting. This release makes one attempt and does not automatically retry even definite transient rejection.
- `suppressed`: the dispatch policy recheck blocked the message before the provider call.
- `delivery_unknown`: a timeout, connection error, ambiguous server response, missing success identifier or interrupted claimed attempt. It is never automatically resent. A policy infrastructure error detected before any provider call safely releases the job back to queued for a later check.

PostgreSQL also persists the host tenant/key fingerprint and policy (senders, templates, consent and suppressions). Plaintext keys and provider secret values remain external. The PostgreSQL acceptance row atomically stores message, tenant-scoped idempotency key, original receipt and pending job. Claims use `FOR UPDATE SKIP LOCKED` in a transaction and persist unknown status before network I/O. A second dispatcher cannot claim the same job. Completed provider IDs are stored in `messages.provider_id`; the deterministic attempt ID is `attempt_<message_id>`. A crash between provider acceptance and saving the result can leave no provider ID; use the retained request/message identity and provider logs to investigate. SendGrid requests include Relay360 message/attempt IDs in custom arguments. Use PostgreSQL backup facilities such as `pg_dump` and preserve the database volume; copying running database files is not a backup procedure.

The outgoing adapter owns PostgreSQL connections, migrations and repositories; interfaces remain in core. The current worker runs serially in the API process, and database operations are async. API and dispatcher share a connection guarded for transactions; a connection pool and separate worker process are future capacity work. Closed connections reconnect before the next operation; interrupted provider attempts remain unknown. Idempotency receipts last indefinitely in PostgreSQL unless an operator removes records. Memory receipts last until process exit.

Graceful API shutdown aborts any remaining worker attempt; a claimed attempt remains unknown. Preserve the database during deployment. There is no automated reconciliation or verified provider callback ingestion yet, so this release cannot automatically transition submitted/unknown messages to delivered or apply later bounces. `delivered` remains in the existing contract for future verified events. Do not reset claims or submit a new key until provider acceptance has been reconciled. This is a remaining delivery-tracking limitation, not a credentials issue.

## Rust SDK

Add `relay360-sdk` as a path dependency from this workspace (`packages/sdk`). It currently follows the workspace's private/unpublished crate convention. It depends on core and HTTP libraries; it does not depend on the server, storage or providers. The SDK accepts an HTTP(S) API root, supports an optional base path, uses typed shared wire models and API errors, disables redirects, and never automatically retries sends. Retain the same idempotency key and request when manually retrying after a transport error.

```rust,no_run
use relay360_sdk::{Client, SendRequest};

# async fn example() -> Result<(), Box<dyn std::error::Error>> {
let client = Client::new("http://127.0.0.1:8080", "your-relay360-api-key")?;
let accepted = client.messages().send(SendRequest::Sms {
    sender_id: "sms".into(),
    to: "+15555550101".into(),
    body: "Your order has shipped".into(),
}, "order-42").await?;
let status = client.messages().get(&accepted.message_id).await?;
# Ok(())
# }
```

SendGrid/Gupshup/Twilio credentials stay on the server; SDK consumers only need the Relay360 API key. Direct callers continue using the existing OpenAPI payloads at `packages/core/openapi/v1.yaml`. [Verification and remaining blockers](DELIVERY_VERIFICATION.md) distinguish fixtures from live delivery.

## Operator-owned SMTP

Transactional text and HTML can also use the SMTP provider. See [local SMTP setup](SMTP.md) for one-command API/Postfix startup, mailbox verification, TLS/authentication settings and limits. SMTP templates and promotional sends are rejected with the existing 403 policy response.

## Phone channels default off

Relay360 normally serves internal email for Agent360, Op360 and our other owned applications using Postfix/SMTP. The default simulation policy is email-only SMTP and requires no paid-provider credentials. Existing SendGrid mappings remain legacy explicit policy choices; new/default email setup uses SMTP. SMTP currently supports transactional text and HTML, while legacy email template/promotional features require their existing explicit policy mapping and are not silently translated.

`RELAY360_ENABLE_SMS=false` and `RELAY360_ENABLE_WHATSAPP=false` are independent defaults in root `.env`, Compose, native bootstrap and custom gateway constructors. Invalid boolean values fail startup. New disabled-channel requests return the existing 403 forbidden response before queueing. Existing receipt replays still return the original acceptance and never create another job. Runtime and gateway repeat the gate, including simulated mode. Disabled channel mappings do not resolve or require their provider credentials, even if old sender records remain in the saved policy.

The console config exposes availability and hides disabled compose workflows. The API is authoritative; changing browser controls cannot enable a channel. Opting in requires the corresponding flag, valid server policy, required credentials and the existing sender/recipient consent checks. Compose supplies the same flags to API and console. Rebuild/restart applies changed process settings; this implementation does not restart an existing user stack automatically.

### Historical queue safety

Schema migration 2 adds `phone_opt_in`, default false for existing rows, without deleting or rewriting sender data, payloads, receipts or statuses. Pre-upgrade phone jobs remain held even if a channel is enabled, and do not block email jobs. Historical lookup and idempotency receipts remain available. There is no bulk release endpoint. Inspect/reconcile original recipient consent and provider outcome before a deliberate new submission with a fresh idempotency key; never bypass the marker to release a batch.

Phone work accepted under explicit opt-in receives the marker. If its gate is off when dispatched, the existing runtime records Suppressed without contacting a provider. Re-enabling does not revive it. Previously claimed/uncertain work still remains DeliveryUnknown without automatic retry. Existing stored policy is not automatically reimported when fixture files change. Back up databases normally and retain credentials; no migration resets volumes or API-key fingerprints.

## Recipient unsubscribe

Set `RELAY360_UNSUBSCRIBE_ORIGIN=https://mail.example.org` to your public HTTPS origin on every sending instance. Forward only GET and POST on `/v1/unsubscribe/{token}` to the API without authentication. Keep tokens out of proxy logs and analytics. Test the public route from outside your network before enabling sends. Leave the origin empty for private installations without a public route. This omits Relay360 links while existing opt-outs remain enforced. Keep old origins reachable for previously sent links.

Relay360 adds a confirmation link to SMTP and SendGrid text and HTML, including rendered saved templates. For SendGrid dynamic templates, add `<a href="{{relay360_unsubscribe_url}}">Unsubscribe from all emails</a>` and set `has_relay360_unsubscribe_link` to true in each template mapping. The URL is reserved and supplied at dispatch. Missing attestation blocks the template when the origin is set. SendGrid ASM settings still apply to promotions. The Relay360 link replaces the default ASM footer on rendered bodies when enabled. Provider-only group opt-outs do not update Relay360 automatically.

Opening the link changes nothing. Anyone holding it can confirm by POST. PostgreSQL retains the opt-out for that case-insensitive address across all senders in the tenant, including verification and password reset email. New requests return 403. Existing receipts replay normally and queued messages become suppressed at dispatch. Mail already handed off or in flight cannot be recalled. Other tenants and channels are unaffected.
