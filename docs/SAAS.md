# Customer workspaces

Relay360 can act as a relying party of a **dedicated Auth360 Customer Identity installation**. It does not manage passwords. Hosted Auth360 sign-in supplies signup, email verification and recovery. Customer identities appear in the `Relay360 customers` directory. Relay360 maps `(issuer, subject)` to a local user; an email match never merges identities.

## Local identity setup

The reference checkout at `../auth360` is only read as build input. This separate Compose project owns its database, keys, customer directory and capture SMTP service. It does not depend on Relay360's API, worker, SMTP or database. Existing services need not be stopped.

1. Create a temporary Python environment with `argon2-cffi==25.1.0` (for example `uv run --with argon2-cffi==25.1.0 python infra/identity/initialize.py`). The initializer creates private, ignored `infra/identity/.local/` configuration once. It refuses to replace existing state.
2. Run `docker compose -f infra/identity/compose.yml up --build -d`. Set `AUTH360_SOURCE` if the read-only source checkout is elsewhere. API: `http://localhost:3402`; hosted UI: `http://localhost:3412`; local capture: `http://localhost:3425`. Use localhost consistently in browser URLs.
3. Once Auth360 is ready, run `python3 infra/identity/configure.py`. This creates the dedicated open-signup directory, activates a signing key, registers the confidential code-only PKCE client and saves private relying-party settings. A pending secret-issuance marker prevents unsafe retries after an ambiguous failure. Do not delete that marker without recovering or rotating the client secret through Auth360 administration.
4. To enable the relying party, start Relay360 with `docker compose -f docker-compose.yml -f docker-compose.saas.yml --profile full up --build -d`. This step changes running services and is an operator action; the implementation task does not run it.
5. Open `http://localhost:3000/settings`, choose **Sign in or create an account**, complete hosted verification using the local capture inbox, then create your workspace. Signup/recovery messages travel directly from Auth360 to its capture SMTP endpoint.

The default capture configuration cannot send external mail. `local_dev` signing and `local_fixture` SMTP are development-only. The hosted identity service shares the capture container's network namespace because Auth360 restricts plaintext fixture SMTP to loopback. Production must replace this with independent authenticated TLS SMTP, independent durable identity credentials and production signing custody.

## Sessions and backend trust

Customer dashboard configuration is opt-in; all OIDC/gateway settings are unset by default. The Node host exchanges authorization codes, validates ES256/RS256 signature, issuer, audience, nonce, expiry and verified email, and holds access tokens only server-side. State is one-use, expires in five minutes and is bound to an HttpOnly browser cookie. Sessions use random opaque handles, expire at access-token expiry (at most one hour) with a 30-minute idle limit, and require fresh online introspection and UserInfo. The host fails closed if Auth360 is unavailable. No automatic token refresh is attempted; sign in again after expiry. Sign-out invalidates local authority before best-effort upstream revocation.

Sessions and pending login transactions are process-local and bounded. Use one dashboard host or sticky routing; a restart signs users out. Workspace and key data remain durable in PostgreSQL.

The host asserts verified identity to private `/dashboard/*` API routes with `RELAY360_DASHBOARD_GATEWAY_SECRET`, `x-relay-issuer`, `x-relay-subject` and `x-relay-email`. The API compares the secret in constant time, pins the issuer and checks current membership for every operation. Incoming browser identity headers are discarded. Never expose the gateway secret in browser bundles, VITE variables, caller keys, logs or public proxies. Keep the API private; use TLS for host-to-API traffic across machines. `RELAY360_OIDC_INTERNAL_ORIGIN` changes only server-to-server transport to the same configured public issuer.

`RELAY360_PUBLIC_ORIGIN` must be the exact public dashboard origin. HTTPS origins use Secure `__Host-` cookies. HTTP is accepted only with `RELAY360_AUTH_ENVIRONMENT=local` and loopback public origins. Cookie mutations require the exact Origin. Same-origin `/api/dashboard/*` paths are allowlisted; browser users never call private identity-assertion routes directly. The OpenAPI document includes both private API routes and separately labeled dashboard-host routes.

## Workspaces and permissions

Users can create multiple workspaces and belong to multiple teams. Select the active workspace in settings. Selection is checked server-side; supplying a workspace identifier cannot grant access.

| Role | Read messages/templates | Send/save templates | Branding/domains/keys | Invite/remove members |
| --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes |
| Admin | Yes | Yes | Yes | No |
| Editor | Yes | Yes | No | No |
| Viewer | Yes | No | No | No |

The creator is the permanent owner in this release; owner transfer/deletion is not implemented. Owners can create email-bound invitation links for admin/editor/viewer roles. Links expire in 48 hours, are consumed once, and must be shared privately. Relay360 does not send invitation emails. The recipient must sign in with that currently verified email. Removing membership takes effect at the next backend request. Invitation and API-key secrets are stored as hashes; keys are displayed once on creation and support immediate revocation. Programmatic bearer keys use the same existing tenant-scoped messaging/template endpoints and have sending/template authority for their workspace.

## Branding and customer-owned domains

Settings store an HTTPS logo URL, primary hex color, footer and default bare sender email. Preview applies supplied branding to the current unsaved template content. Saved-template sends snapshot workspace branding at acceptance: HTML includes the logo, color and footer; plain text includes the footer. Raw API content stays caller-owned. Later branding changes affect future saved-template sends, and do not change accepted snapshots or idempotent replays. Draft state stays in memory per workspace and survives Build/Preview switches and workspace changes within the tab; it is cleared by a page reload.

Connect an existing domain, then copy its `_relay360.<domain>` TXT record to the authoritative DNS host. No domain purchase, search, transfer, registration or registrar integration exists. The trusted dashboard host discovers authoritative nameservers and sends nonrecursive TXT queries directly to public IPv4 server addresses. It accepts only authoritative, untruncated, successful exact-owner TXT answers matching the unpredictable workspace-bound challenge. Lookups are bounded; unavailable or missing DNS does not grant verification. IPv6-only authoritative servers and challenge CNAME delegation are not supported in this release. The API stores seven-day evidence; failed refresh clears it. DNS proof is independently bound to each workspace.

Ownership does not create provider credentials or attest SPF/DKIM configuration. Ask the operator for exact provider-specific SPF and DKIM records; merge SPF into one record and add DMARC at `_dmarc`. Do not invent DKIM keys or copy generic records. Operator provisioning uses the existing deliberate delivery-policy import flow: assign the workspace's `ws_...` tenant, sender ID, exact default sender address and approved transport. On **live** workspace sends, acceptance and dispatch both require that operator sender to match the workspace default sender and a domain with current verification. Unknown workspace tenants fail closed. Existing operator tenants retain their policy behavior. Simulation remains explicit and performs no external delivery.

## Production checklist

Provision public HTTPS origins and a dedicated Auth360 deployment/database/directory/client. Keep Auth360's SMTP transport independent of Relay360; configure TLS credentials and production signing custody. Register the exact `/auth/callback` URL, code grant, PKCE S256, `client_secret_basic`, verified directory membership, and `openid profile email` scopes. Disable machine/client-credentials admission for this client. Supply independent random gateway and OIDC client secrets through deployment secret management. Configure persistent PostgreSQL, private API networking, DNS/provider records, approved sender policy and service health monitoring. The local Compose initializer/configurer is development-only.

Delivery history and bounce handling remain follow-on work. Marketing/campaign automation, billing and external deployment are outside this implementation.

## Isolated verification

The verifier uses separate loopback ports (35402 identity API, 35412 hosted UI, 35425 SMTP capture, 35808 Relay360 API and 35170 dashboard), fresh databases and temporary credentials. It terminates only processes it started. Build the actual Auth360 API into a separate target directory so the source checkout stays read-only:

```sh
CARGO_TARGET_DIR=/tmp/relay360-auth360-target cargo build --manifest-path ../auth360/Cargo.toml --locked -p customer-identity-api-server --bin customer-identity-api
npm --prefix apps/web run build -- --outDir /tmp/relay360-saas-dist
cargo build --workspace --locked
docker run -d --name relay360-saas-verification -e POSTGRES_PASSWORD=fixture-only -p 127.0.0.1:55439:5432 postgres:17-alpine
python3 scripts/verify_saas.py --auth360-binary /tmp/relay360-auth360-target/debug/customer-identity-api
docker rm -f relay360-saas-verification
```

This requires the Auth360 hosted UI build already present in the reference checkout, uv, Docker and installed Chrome for Playwright. Use `--auth360-source`, `--postgres-container`, `--postgres-port` and `--dist` for isolated alternatives. The verifier creates its own local SMTP capture service and `.test` users; it never sends live email. After the browser journey it stops its temporary Relay360 processes and confirms independent Auth360 recovery mail still reaches capture. It removes its fixture databases and preserves temporary logs for diagnosis. The standalone Compose configurations are validated separately; this verifier does not deploy the Compose stack.

For dashboard packaging checks without touching project services, run `python3 scripts/verify_web_image.py`. It builds the web image, tests default and SaaS-configured startup in disposable containers, and checks transitive server imports without source mounts.
