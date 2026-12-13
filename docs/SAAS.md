# Customer workspaces

Relay360 can act as a relying party of Auth360 Customer Identity. The common production login host selected for both platforms is **https://auth.accord360cloud.com**, with a distinct Relay360 client and a separately confirmed full issuer; see [shared identity preparation](SHARED_IDENTITY.md). The dedicated local installation below remains a test setup. It does not manage passwords. Hosted Auth360 sign-in supplies signup, email verification and recovery. Local test identities appear in the `Relay360 customers` directory; the shared production directory is confirmed by the identity owner. Relay360 maps `(issuer, subject)` to a local user; an email match never merges identities.

## Local identity setup

The reference checkout at `../auth360` is only read as build input. This separate Compose project owns its database, keys, customer directory and capture SMTP service. It does not depend on Relay360's API, worker, SMTP or database. Existing services need not be stopped.

Run the coordinated local entry point:

```sh
python3 scripts/start_local_saas.py --origin http://localhost:3000
```

It initializes ignored private configuration in `infra/identity/.local/` once, builds and waits for dedicated Auth360 services, provisions the `Relay360 customers` directory and confidential PKCE client, then builds/reloads only Relay360 API and web using the SaaS overlay. Existing Relay360 database/SMTP services and volumes are preserved. `--skip-build` reuses already-built images. Requirements: Docker Compose, uv and the read-only sibling Auth360 source (or `AUTH360_SOURCE`). An existing client origin is preserved; changing it requires deliberate client registration changes.

Open `http://localhost:3000`, choose **Sign in or create an account**, verify email through the local inbox at `http://localhost:3425`, then sign in. Relay360 creates one **Personal Workspace** per verified identity on session load, including for existing users. New sessions select it automatically. Switching to a team workspace keeps that selection for the session. Identity API is `http://localhost:3402` and hosted UI is `http://localhost:3412`. Signup/recovery mail travels independently from Auth360 to capture SMTP. The provisioning script refuses unsafe retries after ambiguous secret issuance; recover/rotate the secret rather than deleting its pending marker.

The default Compose configuration without the SaaS overlay serves the public landing page, but cannot open a dashboard until customer authentication is configured. All dashboard pages live below `/dashboard`; direct requests and refreshes require a valid session before HTML is served. Anonymous protected/unknown frontend URLs redirect to `/`; authenticated unavailable URLs redirect to `/dashboard`. Valid legacy dashboard paths redirect to their authenticated replacements. API, assets and authentication callbacks retain their own handling.

The default capture configuration cannot send external mail. `local_dev` signing and `local_fixture` SMTP are development-only. The hosted identity service shares the capture container's network namespace because Auth360 restricts plaintext fixture SMTP to loopback. For the Relay360-backed production path, use the independent sending API and its authenticated TLS SMTP as described in AUTH360_EMAIL.md, plus durable identity credentials and production signing custody. The existing identity Compose remains the direct-capture compatibility setup; the new sending integration uses the explicit Relay360 transport in the Auth360 feature configuration.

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

Settings store an HTTPS logo URL, primary hex color, footer and default bare sender email. Preview applies supplied branding to the current unsaved template content. Saved-template sends snapshot workspace branding at acceptance: HTML includes the logo, color and footer; plain text includes the footer. Raw API content stays caller-owned. Later branding changes affect future saved-template sends, and do not change accepted snapshots or idempotent replays. The editor has Build, Preview and Request body tabs in that order. Preview and the inline request example reflect unsaved content and current values. Inputs survive tab switches. Workspace drafts stay in memory per workspace until saved; save workspace templates before reloading. Template save/load and message lookup use the dashboard session and workspace role, independently of a sending API key. Connect API is only an optional sending-flow control; programmatic bearer APIs remain compatible.

Signed-in users may explicitly choose the browser-local library for device-only templates and autosaved local drafts. These survive reload on the same browser profile and origin, and are never automatically published to a workspace. Local copies are available to send after saving them into a workspace template or using the current rendered request content with authorized sending. Browser storage errors are reported; another browser/profile does not inherit the library. Dashboard access is still protected even when using local copies. The appearance control uses shared Accord360 ModeSwitcher with independent System/Light/Dark persistence and the default Emerald palette.

Connect an existing domain, then copy its `_relay360.<domain>` TXT record to the authoritative DNS host. No domain purchase, search, transfer, registration or registrar integration exists. The trusted dashboard host discovers authoritative nameservers and sends nonrecursive TXT queries directly to public IPv4 server addresses. It accepts only authoritative, untruncated, successful exact-owner TXT answers matching the unpredictable workspace-bound challenge. Lookups are bounded; unavailable or missing DNS does not grant verification. IPv6-only authoritative servers and challenge CNAME delegation are not supported in this release. The API stores seven-day evidence; failed refresh clears it. DNS proof is independently bound to each workspace.

Ownership does not create provider credentials or attest SPF/DKIM configuration. Ask the operator for exact provider-specific SPF and DKIM records; merge SPF into one record and add DMARC at `_dmarc`. Do not invent DKIM keys or copy generic records. Operator provisioning uses the existing deliberate delivery-policy import flow: assign the workspace's `ws_...` tenant, sender ID, exact default sender address and approved transport. On **live** workspace sends, acceptance and dispatch both require that operator sender to match the workspace default sender and a domain with current verification. Unknown workspace tenants fail closed. Existing operator tenants retain their policy behavior. Simulation remains explicit and performs no external delivery.

## Production checklist

Confirm the public HTTPS origins and the common Customer Identity issuer/directory, then provision a distinct Relay360 dashboard client using the [shared-service preparation guide](SHARED_IDENTITY.md). Route the new Auth360 mail configuration through the independent Relay360 sending API, which authenticates its service key without calling Auth360 or the dashboard. Configure authenticated TLS SMTP on that sender and production signing custody on identity. Existing explicit direct-SMTP deployments remain compatible; see AUTH360_EMAIL.md. Register the exact `/auth/callback` URL, code grant, PKCE S256, `client_secret_basic`, verified directory membership, and `openid profile email` scopes. Disable machine/client-credentials admission for this client. Supply independent random gateway and OIDC client secrets through deployment secret management. Configure persistent PostgreSQL, private API networking, DNS/provider records, approved sender policy and service health monitoring. The local Compose initializer/configurer is development-only.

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

## Running-stack verification

`python3 scripts/verify_local_saas.py` exercises the configured local Compose stack using fresh browser contexts and captured `.test` verification mail. It checks actual hosted signup/sign-in, automatic personal workspace selection, workspace template saving without a key, local save/reopen, unsaved preview/request tabs, protected/legacy/unknown routes, tenant denial, unauthenticated sending denial, appearance and sign-out. It creates fixture accounts/workspaces in the local databases and never touches existing browser tabs.

See [standalone Auth360 email delivery](AUTH360_EMAIL.md) for the independent Docker sending API, local capture and strict deployment configuration. It has no dashboard or Auth360 authentication dependency.

## Dashboard UI preview

Build the web assets with `npm --prefix apps/web run build`, then run `node scripts/preview_web.mjs`. Open `http://localhost:3171/dashboard/templates`. This separate loopback preview uses sample workspace/template data, does not read environment credentials, and never proxies to the real API or sends mail. Template edits live only in preview memory; browser-local copies belong to this separate origin. Stop the preview process to end it. It does not reload or replace any Compose service.

The template screen loads the selected library automatically, supports name/subject search and keeps Save available across editor tabs and scrolling. Workspace selection is in the sidebar (Menu on narrow screens). Browser/workspace storage is explicitly labeled, with separate restored drafts. Workspace settings surface sender/domain setup; verified ownership does not attest operator transport readiness.

## Compose with saved workspace templates

In Compose, choose **Use saved template** or select **Saved workspace template** under Content format. The list uses the current workspace session, independently of a sending API key. Select a saved name and enter the discovered values. Relay360's existing server renderer validates and previews the subject/body, including safe HTML and URL interpolation. The saved subject is authoritative; edit the template to change it. Plain text, HTML and operator-configured provider aliases remain separate options. Browser-local drafts must first be saved to the workspace to appear here.

Queueing submits the existing `saved_template` name/values schema with the workspace session. The application resolves that workspace's saved version, applies branding and snapshots rendered subject/content at acceptance. Exact retries keep the same payload and idempotency key; later template edits cannot alter an accepted message. Preview does not reserve a template version or send mail.

Local SMTP supports these saved templates because the server renders them into transactional text or HTML before dispatch. Configured provider template aliases are not the same path and are not supported by the SMTP adapter. A mode label is not authorization: the bundled `local-email` policy belongs to operator tenant `local`; an Agent360/customer workspace still needs deliberate operator provisioning of its exact workspace tenant/sender, a matching default sender and current workspace-bound domain evidence. No automatic tenant fallback or policy relaxation is performed by the UI. Existing Postfix configuration restricts delivery to its local fixture mailbox.

For a disposable end-to-end check, build the web and API, then run:

```sh
npm --prefix apps/web run build
cargo build --workspace --locked
python3 scripts/verify_saved_template_smtp.py --auth360-binary /absolute/path/to/customer-identity-api
```

This starts fresh PostgreSQL and restricted Postfix containers, real isolated Auth360/API/web processes and fresh browser accounts. Reserved-domain evidence is synthetic fixture setup in the disposable database only. The test verifies denial before provisioning, session-authorized template selection/rendering, durable acceptance, one Postfix mailbox message, and exact replay after editing the source template. It removes only its own containers/volumes and processes. It does not configure any existing workspace, send public email or assert inbox delivery beyond the local fixture mailbox. Auth360 source defaults to the sibling checkout; use `--auth360-source` for a separate built checkout. Chrome, Docker, uv and the built hosted identity UI are required.
