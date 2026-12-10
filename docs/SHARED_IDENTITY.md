# Relay360 dashboard on common Customer Identity

The selected customer-facing hosted login origin is **https://auth.accord360cloud.com**. Auth360 platform and the upcoming Relay360 SaaS dashboard use the same Customer Identity service, with **separate OIDC clients**. That hostname is a rollout decision, not a confirmed issuer. The full issuer may contain a directory path or use a different public API origin. Obtain its exact value and discovery from the Auth360/infra owners; do not derive it from this hostname or guess a directory id.

This repository has not activated a production dashboard origin, issuer, client id or secret. The existing local identity installation and running services are unchanged. No client is registered by the preparation tool.

## Already supported

Relay360's Node dashboard host already implements confidential authorization-code sign-in with PKCE S256, one-use state/nonce and browser binding; signature, issuer, audience, expiry and verified-email validation; opaque server-held sessions; introspection/UserInfo checks; and secure host-only cookies on HTTPS. It registers `/auth/callback`, redirects successful sign-in to `/dashboard`, and protects direct dashboard loads. The Rust backend maps issuer plus subject to users and checks each workspace membership/role. Shared identity sign-in grants no workspace role by itself. Auth360 platform roles/groups are not imported as Relay360 authority.

Use a distinct `Relay360 dashboard` code client in the confirmed shared directory. Do not reuse the Auth360 platform client or the private transactional sending key. Existing local setup creates a dedicated test directory; do not run that local bootstrap against the shared production installation to create another directory or change signup policy.

The runtime currently requires discovered authorization, token, JWKS, introspection and UserInfo endpoints on the issuer authority. The authorization endpoint can redirect into the hosted login UI as in the validated local flow. If production discovery advertises a different-origin endpoint, coordinate that contract before rollout; the preparer rejects metadata the current runtime cannot accept.

## Exact registration contract

For the **confirmed Relay360 dashboard origin**, with no path/trailing slash:

| Setting | Value derived from verified app routes |
| --- | --- |
| Redirect URI | `<dashboard-origin>/auth/callback` |
| Registered post-logout return URI | `<dashboard-origin>/` |
| Successful sign-in destination | `<dashboard-origin>/dashboard` |
| Local logout request | `POST <dashboard-origin>/auth/logout`, exact Origin + session cookie |
| Client authentication | `client_secret_basic` |
| Grant/response | Authorization code / `code` |
| PKCE | Required, S256 |
| Admission | Verified directory members |
| OIDC scopes | `openid profile email` |
| Client credentials / refresh grant | Disabled for this dashboard client |
| Organization requirement | None; Relay360 manages workspace membership |

Logout invalidates Relay360's own session and makes a best-effort access-token revocation call; the browser returns home. It does **not** initiate provider-wide logout or clear Auth360 platform's session. The registered post-logout URL is an exact return allowlist, not a new callback handler. Shared-service SSO may permit a subsequent sign-in without re-entering credentials.

Same-origin `POST /auth/logout` clears the local cookie and session even when the identity service is unavailable, the access token was revoked, or the local session is missing/expired. Repeated logout returns success. Origin validation still applies; protected workspace routes continue to require live identity checks. Revocation failure never restores local authority.

## Offline preparation

Obtain a discovery JSON document over the owner's verified HTTPS issuer endpoint (`<full-issuer>/.well-known/openid-configuration`). The following tool reads that file offline; it does not fetch discovery, register a client, change DNS or start a container. Replace shell variables with confirmed nonsecret inputs and private file paths; no production values are supplied by this guide.

```sh
python3 scripts/prepare_dashboard_identity.py \
  --origin "$CONFIRMED_RELAY360_DASHBOARD_ORIGIN" \
  --issuer "$CONFIRMED_CUSTOMER_IDENTITY_ISSUER" \
  --discovery-file "$VERIFIED_DISCOVERY_FILE" \
  --output "$NEW_PRIVATE_REGISTRATION_DIRECTORY"
```

This creates only `registration.json` and `plan.json`. The plan records the selected login host separately from issuer and remains `activated: false`. The identity owner can review/register the manifest in the confirmed directory after separate authorization. The tool requires discovery to match the pinned issuer and advertise code, S256 and `client_secret_basic`; it never changes the service's signup policy.

After the distinct client has actually been provisioned, stage private environment files in a **fresh** directory:

```sh
python3 scripts/prepare_dashboard_identity.py \
  --origin "$CONFIRMED_RELAY360_DASHBOARD_ORIGIN" \
  --issuer "$CONFIRMED_CUSTOMER_IDENTITY_ISSUER" \
  --discovery-file "$VERIFIED_DISCOVERY_FILE" \
  --client-id "$REGISTERED_RELAY360_CLIENT_ID" \
  --platform-client-id "$EXISTING_AUTH360_PLATFORM_CLIENT_ID" \
  --client-secret-file "$PRIVATE_RELAY360_CLIENT_SECRET_FILE" \
  --gateway-secret-file "$PRIVATE_DASHBOARD_GATEWAY_SECRET_FILE" \
  --output "$NEW_PRIVATE_STAGING_DIRECTORY"
```

Both client ids are required to reject accidental reuse. The gateway secret is a separate web-to-Rust assertion credential (at least 64 characters), shared only by Relay360 dashboard host and its own workspace API. It must differ from the client secret. Preserve an existing gateway where reusing an existing workspace API. Neither credential is the independent email sending API key.

The tool validates all inputs before writing, exclusively creates its output directory, and writes files with private permissions. It refuses overwrites and partial credentials. `relay-api.env` contains only issuer and gateway; `relay-web.env` adds the actual origin and OIDC client credentials in production mode. It does not add a local identity backchannel. Store production files outside the repository. `infra/dashboard/.local/` is ignored for development/test preparation and excluded from Docker build context.

## Deployment configuration review

The new `docker-compose.dashboard.yml` overlay is for the common/remote identity service. Use it with the base file only, **not** `docker-compose.saas.yml` (which intentionally joins the local identity network and forces `identity-mail:3002`). No identity service or identity Docker network is added by the shared-service overlay.

```sh
export RELAY360_DASHBOARD_API_ENV_FILE="$NEW_PRIVATE_STAGING_DIRECTORY/relay-api.env"
export RELAY360_DASHBOARD_WEB_ENV_FILE="$NEW_PRIVATE_STAGING_DIRECTORY/relay-web.env"
docker compose -f docker-compose.yml -f docker-compose.dashboard.yml --profile full config --quiet
```

This validates configuration without starting anything. Do not print a fully resolved configuration containing real secrets into logs. The overlay uses Compose raw env files to preserve literal credentials without interpolation; use Compose 2.30+ ([official env-file documentation](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/)). It requires explicit private file paths, with no production identifier/credential default. It is an authentication overlay, not an ingress/TLS/database deployment recipe: the infrastructure owner must supply the actual dashboard HTTPS ingress, private workspace API/database networking, secrets and persistence policy. Its base remains the existing dashboard/API stack, not the separate sending deployment.

No configuration has been applied in this task. Production activation needs explicit deployment authorization after the confirmed registration and infrastructure are ready. If a future rollout changes an existing issuer, identities are different `(issuer, subject)` pairs: do not merge users by email or silently replace a live issuer. Plan an authorized account/workspace transition if necessary.

## Sending remains independent

Auth360's email uses the already-deployed private Relay360 transactional API with its own service key. This work neither edits `infra/sending` nor routes email through the SaaS dashboard. Dashboard sign-in can depend on Customer Identity while the sending API authenticates and dispatches without that service or the dashboard. The deployment inputs and credentials are separate; see [Auth360 email delivery](AUTH360_EMAIL.md).

## Verification and rollout prerequisites

Run `python3 scripts/test_dashboard_identity.py` for offline preparation/rejection cases and a Compose-only fixture render. `npm --prefix apps/web test` verifies the existing local issuer flow and production-shaped HTTPS code/callback/cookie/logout behavior without production requests, including rejecting a platform-client audience. Workspace/protected-route regression tests continue to use isolated fixtures.

The coordinated rollout still needs: (1) confirmed full issuer and verified discovery, (2) actual Relay360 dashboard HTTPS origin/ingress, (3) a distinct registered Relay360 client id and private secret plus the platform client id for comparison, (4) the matching dashboard gateway credential and workspace API deployment, and (5) confirmation that service endpoints, verified-email scopes, redirect/logout allowlists and connectivity match the discovered contract. Client registration, production discovery retrieval, DNS, deployment, shared-session browser smoke and any issuer migration remain owner actions requiring their concrete inputs and authorization. No live mail is needed for these configuration checks.
