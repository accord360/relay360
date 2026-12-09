# Relay360 dashboard

A React + Vite application with TanStack Router and Query, backed by Relay360's existing message submission and status APIs. The UI uses the actual `@accord360/ui` package for its shadcn-based console shell, navigation, cards, buttons, fields, badges and emerald light/dark/system themes, ModeSwitcher and accessible tabs. Auth360 provides a separate Customer Identity runtime for optional hosted customer sign-in; its source and workspace packages are not copied or imported into the React app.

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
- API validation/auth/policy/not-found/conflict/unavailable errors; disconnected, empty, pending and successful states; responsive navigation and persistent System/Light/Dark appearance.

Customer mode adds hosted signup/sign-in, workspace onboarding/selection, roles, team invitations, key management, branding and domain DNS instructions in Workspace settings. Email templates support listing, editing and isolated HTML preview. Sender IDs still come from operator configuration. Billing, delivery history, usage dashboards and bounce handling remain outside this implementation; delivery callbacks/reconciliation remain absent.

## Shared UI source of truth and releases

Source: the separate **Accord360 UI** repository at `/Users/akshaypc/Developer/accord360-ui`. Its gallery and shadcn primitives are owned there. Relay360 has no parallel shadcn setup or shared component/theme source. Its CSS is limited to messaging workflow layout and references the library's tokens.

`package.json` declares `@accord360/ui` as `file:vendor/accord360-ui-0.4.1.tgz`. The tarball is a real built artifact from `accord360-ui/artifacts`, intentionally included as a distribution dependency (not unpacked source). The lockfile pins its integrity. `vendor/provenance.json` records its source/version and SHA-256. A clean `npm ci` and Docker build need only this repository, never an external filesystem import or sibling symlink. Nothing is published automatically.

To adopt a new library artifact after building/packing it in its owning repository:

```sh
npm run update:ui -- /absolute/path/to/accord360-ui/artifacts/accord360-ui-VERSION.tgz
npm ci
npm run build
npm test
npm run test:e2e -- tests/ui.spec.ts
```

The explicit update command copies the package artifact, updates dependency metadata/provenance and regenerates the lock entry. Review those changes together, including version and checksum. Keep reusable styling/component changes in Accord360 UI, then consume a new artifact here. Do not edit `node_modules`, copy shared CSS or add sibling source aliases to Vite.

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
