# Relay360 dashboard

A React + Vite application with TanStack Router and Query, backed by Relay360's existing message submission and status APIs. The UI uses the actual `@accord360/ui` package for its shadcn-based console shell, navigation, cards, buttons, fields, badges and shared theme palettes, AppearancePicker and accessible tabs. Auth360 provides a separate Customer Identity runtime for optional hosted customer sign-in; its source and workspace packages are not copied or imported into the React app.

The routing/data setup follows the current official [TanStack Router code-based quickstart](https://tanstack.com/router/latest/docs/framework/react/examples/quickstart) and [TanStack Query React documentation](https://tanstack.com/query/latest/docs/framework/react/overview), checked during implementation.

## Run with the local stack

From the Relay360 repository root:

```sh
docker compose --profile full up --build -d
```

Open [the public home page](http://localhost:3000). Full starts web, API with its embedded dispatcher, and PostgreSQL in **simulated acceptance** mode. Dashboard routes require customer sign-in. Enable the dedicated local Auth360 stack with `python3 scripts/start_local_saas.py --origin http://localhost:3000` from the repository root, then sign in and create a workspace; see [the SaaS guide](../../docs/SAAS.md). **Connect API** is available only within sending for an optional programmatic key; editing and lookup use the customer session.

`RELAY360_WEB_PORT` changes the loopback host port. Default-mode web configuration contains upstream origin, delivery mode and channel flags; it does not receive the operator sending key, database password or provider credentials. Optional SaaS mode additionally supplies server-only OIDC client and private gateway credentials. The supplied API key is sent only in an authorization header and held only in React tab memory. Disconnect/reload clears it and associated query results. Browser storage never retains API keys or submitted messages. Explicit browser-local templates/drafts, library choice and appearance preference persist locally; workspace templates persist in PostgreSQL. Customer authentication uses an opaque HttpOnly cookie; upstream access tokens remain server-side.

## Native development

Requires Node 24+ and npm. From `apps/web`:

```sh
npm ci
RELAY360_API_ORIGIN=http://127.0.0.1:8080 RELAY360_DELIVERY_MODE=simulate npm run dev
```

Use the actual API mode for `RELAY360_DELIVERY_MODE`; this is host configuration, not a discovered backend capability. Full supplies matching API/web values. Native UI mode defaults to unknown instead of claiming simulation. Vite and the production Node host use the same restricted same-origin proxy. There is no browser CORS workaround or arbitrary upstream URL field.

Production local host: `npm run build && npm start`. It serves the compiled SPA and message proxy. No credential values are substituted into Vite assets. Browser POSTs require a matching Origin and JSON; sends additionally require a valid idempotency key. Protected messaging/template requests use a caller key or the selected customer workspace session. The proxy allowlists message/template routes, enforces a 2 MiB body limit and bounded timeout, refuses redirects, and does not forward upstream headers. APIs/config are no-store. The production host adds CSP and no-referrer headers.

## Supported workflows

- Transactional and promotional email: text, HTML source or configured dynamic template, subject and named string parameters.
- WhatsApp: simulation presets for utility (`order`), authentication (`otp`) and marketing (`sale`), plus custom approved aliases/parameters. Presets are examples, not server discovery. Purpose/category comes from server configuration; no unsupported WhatsApp purpose field is sent.
- SMS: sender alias, one E.164 phone number and text body.
- Immutable first-attempt payload/key, disabled automatic send retries, explicit same-request retry and a new-message reset.
- Original queued receipt, copyable message ID and current status lookup. Queued and submitted never claim recipient delivery. Queued/unknown lookup polls at most ten times and never resends.
- API validation/auth/policy/not-found/conflict/unavailable errors; disconnected, empty, pending and successful states; responsive navigation and system appearance by default with persistent dark mode and accent choices.

Customer mode adds hosted signup/sign-in, automatic Personal Workspace creation and team workspace selection, roles, team invitations, key management, branding and domain DNS instructions in the Workspace sidebar group. The settings overview at `/dashboard/settings` links to dedicated `/members`, `/branding`, `/domains` and `/keys` subpages. Editors and viewers can inspect email branding. Management pages require an owner or admin. Email templates support listing, editing and isolated HTML preview. Sender IDs still come from operator configuration. Billing, delivery history, usage dashboards and bounce handling remain outside this implementation; delivery callbacks/reconciliation remain absent.

## Shared UI source of truth and releases

Source: the separate **Accord360 UI** repository. Its gallery and shadcn primitives are owned there. Relay360 has no parallel shadcn setup or shared component/theme source. Its CSS is limited to messaging workflow layout and references the library's tokens.

The web build pins the shared `@accord360/ui@0.7.0` archive under `vendor/` with npm lockfile integrity pending GitHub Packages publication. No sibling checkout is required. When switching to the registry, remove the archive, its ignore exception and the corresponding Dockerfile COPY step.

Local authentication belongs in a per-user npm configuration outside this repository. Supply a token with `read:packages` and access to this private package; do not put it in source, root `.env`, shell history, screenshots or logs. A user-level npm config can reference a securely supplied environment variable:

```ini
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

From `apps/web`, `npm ci --ignore-scripts --no-audit --no-fund` performs a clean install. To adopt another exact published release, use `npm run update:ui -- VERSION`, then review package/lock changes and run build/tests. The updater accepts registry versions only.

GitHub Actions uses the existing organization secret **GH_PACKAGE_READ_WRITE** only for the install step and the web image's BuildKit secret. Its availability to `accord360/relay360` was checked by secret metadata, without reading its value. Fork PR workflows do not receive organization secrets; an authorized workflow must have package access. No package access setting or remote workflow is changed/run by local verification.

Docker web builds require a package-read `npm_token` or private `npmrc` BuildKit secret. Normal Compose mounts your per-user npm login configuration (default `$HOME/.npmrc`, override with `RELAY360_NPMRC_FILE`) only during installation. This file must contain usable npm authentication in the build; if it references a host environment token instead, use the direct environment-secret form below. For a direct image build with a read token securely present in `NODE_AUTH_TOKEN`:

```sh
docker build --secret id=npm_token,env=NODE_AUTH_TOKEN -f apps/web/Dockerfile -t relay360-web:check .
```

Alternatively, use `--secret id=npmrc,src="$HOME/.npmrc"` for an existing npm login, or an outside-repository private token file with `--secret id=npm_token,src=/private/path/token`. It is read only during dependency installation; npm auth configuration lives in a tmpfs mount. No token is passed as a build ARG, image ENV, copied file, runtime setting or persistent layer. Lifecycle scripts are disabled during credentialed installs. `npm run build` and later browser steps do not receive the package credential. The final image copies only the compiled dashboard and server.

Existing screens consume shared ConsoleShell/navigation, Button/Card/fields/badges, ThemeRoot/AppearancePicker and Tabs/TabsList/TabsTrigger/TabsContent. The language picker now uses the published LanguageSwitcher. SharedUIProvider supplies the app's current English/Hindi locale and messages to shared controls and portals; Relay360 retains its existing catalogs, locale persistence, browser IANA time-zone formatting, draft inputs, branding and authorization. The landing page and dashboard share the same Dark mode switch and Accent menu through AppearancePicker. The monitor button restores system appearance.

## Verification

- `npm run build`: TypeScript and production build.
- `npm test`: restricted proxy tests with loopback fixtures.
- `npm run test:e2e -- tests/ui.spec.ts`: controlled browser checks for composition payloads, exact retry, protected routes, session-based templates, local save/reload, tab state and appearance keyboard/system behavior. Uses installed Chrome through Playwright.
- From the repository root, `python3 scripts/verify_dashboard.py`: builds/starts a new isolated web/API/PostgreSQL Compose project, checks public route protection and authenticated programmatic proxy sends/lookups with simulated delivery, verifies PostgreSQL simulated IDs/submitted outcomes and absence of server credentials in the web container, then removes only its disposable resources. Never targets live recipients.

See the customer-workspace-saas verification record for actual results. Customer mode includes Rust authorization/storage and OpenAPI changes as well as the UI; the SDK messaging wire contract remains compatible.

## Internal email defaults

The console obtains `channels` from `/api/config`. Email remains available; SMS/WhatsApp are absent unless the corresponding `RELAY360_ENABLE_SMS` / `RELAY360_ENABLE_WHATSAPP` environment value is exactly `true`. Missing availability fails closed for phone workflows, and stale drafts are guarded at submit. These UI flags are not authorization; the API independently enforces its gates. Compose passes the same root settings to both services. The default example uses the SMTP fixture mailbox.

## Real hosted customer verification

From the repository root, `scripts/verify_saas.py` runs an isolated real Auth360 API/hosted UI and Relay360 journey. See [the SaaS verification setup](../../docs/SAAS.md#isolated-verification). Existing services and served dashboard output are preserved.

The editor tabs are Build, Preview and Request body. Unsaved content drives both rendering tabs. Workspace template save/load requires the appropriate role, never a sending key. Browser-local copies are explicitly device-only and remain behind dashboard sign-in. To verify actual hosted sign-in and the current running Compose dashboard with fresh test accounts/contexts, run `python3 scripts/verify_local_saas.py` from the repository root; verification mail is captured locally.

For the common production Customer Identity service selected at `https://auth.accord360cloud.com`, use [offline shared-identity preparation](../../docs/SHARED_IDENTITY.md) and the separate `docker-compose.dashboard.yml` overlay. Confirm the actual issuer and distinct Relay360 client; do not reuse the local identity network or Auth360 platform client. Nothing is activated by the preparer.

Customer UI locale selection, catalog maintenance and browser IANA time-zone formatting are documented in [Localization](../../docs/LOCALIZATION.md). The only options are English (default) and Hindi. `npm test` includes the locale runtime tests and catalog audit; `npm run test:e2e -- tests/i18n.spec.ts` checks the rendered locale and viewer-zone contract.

## One production application

Serve https://relay360cloud.com/ and /dashboard through one Node web process.
The public TanStack route uses the current session for its links. The Node guard
checks dashboard navigation and reloads before serving the application shell.
The router also checks the session when navigating in the browser.

Build with `npm --prefix apps/web run build`. The web Dockerfile packages
`apps/web/dist` and the Node server together. Use the manual release workflow
with `include_dashboard=true` and pin the web and private API digests from
`relay360-release/release.json` after checking the source SHA. Leave the
independent sender pin unchanged. Route the entire origin to web port 3000
including /assets, /auth and /api. Probe /healthz. Use one web replica while
sessions and login transactions are process-local.

Set `RELAY360_AUTH_ENVIRONMENT=production` and
`RELAY360_PUBLIC_ORIGIN=https://relay360cloud.com`. Configure the verified
issuer, distinct client ID, client secret and shared gateway credential as
described in [shared identity](../../docs/SHARED_IDENTITY.md). Register
`https://relay360cloud.com/auth/callback` and the apex root for logout.
Set `RELAY360_API_ORIGIN` to the private dashboard API origin. Omit identity
backchannel and web asset overrides. Use `RELAY360_DELIVERY_MODE=live` on
both processes and keep optional channels disabled. The web setting is a
declaration only. Verify the actual API mode and persisted policy independently.

For a dashboard without sending, use a fresh dedicated PostgreSQL database,
an independent operator key, and a delivery configuration containing
`{"senders":[]}`. This permits no senders. Never reuse a simulated database,
production sending database or sender credentials. The API seeds policy only
on first use. Leave provider provisioning to a separate delivery review.

Keep the previous site and its assets available until the combined image passes
origin, login, callback, reload and logout checks. Cut over all paths together.
Retain the previous release for rollback. Avoid caching session or dashboard
responses at ingress.
