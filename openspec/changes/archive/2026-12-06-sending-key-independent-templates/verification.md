# Verification — 2026-12-06

## Shared Accord360 UI
- Local main commit `af0c471`; working tree clean after commit.
- `pnpm check`: type/declaration/gallery checks, 22 Vitest tests, 70 canonical component stories and Storybook production build passed.
- `pnpm verify:package`: fresh pnpm/npm installs, central and compatibility imports, declarations, SSR, CSS, offline lockfile, packed MIT LICENSE and upstream notices passed.
- Official pinned shadcn CLI sources are canonical under components/ui. Custom controls compose these sources; semantic navigation/layout and providers have no artificial interactive wrappers. Old aggregate/native selector and redundant source snapshots removed.
- ModeSwitcher and independent palette ThemeSwitcher have separate behavior tests; Relay360 consumes ModeSwitcher with Emerald defaults.

## Relay360 checks
- Production TypeScript/Vite build passed. Vite reports a bundle-size advisory (about 536 kB before gzip); it is not a build failure.
- 12 Node server/proxy/auth/route checks passed.
- Eight isolated browser UI tests passed: composition shapes, exact uncertain retry, anonymous route guard, workspace-session save/viewer denial, browser save/reload/edit/delete/profile isolation, three current-draft tabs, appearance keyboard/persistence/system following and truthful storage failure.
- Default and SaaS-configured Docker runtime startup passed in disposable containers, including auth/DNS transitive module imports and protected-route redirect.
- Isolated full Compose proxy/API/PostgreSQL check passed with exactly one simulated submission; fixture project/volumes/networks removed. Verification uses an ephemeral database port and explicit unused small subnets because this machine has exhausted Docker's default network pools; no unrelated network was pruned.
- No Rust sources changed in this slice. Earlier SaaS implementation's Rust fmt/clippy/workspace/database authorization checks are recorded with that change, rather than claimed as rerun here.

## Actual running stack
- Canonical dashboard origin: http://localhost:3000. Public `/`; protected `/dashboard` routes. Actual hosted callback returns `/dashboard`.
- Dedicated identity API/UI/database and independent Mailpit capture are healthy. API http://localhost:3402; hosted UI http://localhost:3412; captured mail http://localhost:3425. Private bootstrap/client credentials remain ignored under infra/identity/.local.
- `python3 scripts/verify_local_saas.py` passed real hosted signup, captured email verification, sign-in, onboarding, branding, workspace save/reload without a sending key, unsaved preview/request content, local copy reload, anonymous/legacy/unknown route behavior, nonmember denial, unauthorized sending rejection, directory membership, appearance and sign-out.
- Only authorized API/web were reconfigured for authentication; final UI refresh recreated only web. Original Relay360 DB `47b400634da3` and SMTP `fb756ba9d100` remain healthy and unchanged. Existing data/volumes preserved.
- Verification uses fresh browser contexts and `.test` accounts; no user tab was opened/refreshed and no live recipient email was sent. Smoke accounts/workspaces remain in the local development databases.

## Operational limits
- An old open draft cannot gain autosave retroactively: copy its inputs before the first refresh. Then open the canonical localhost home page and sign in.
- Sessions are process-local; host restart requires sign-in. Workspace templates persist in PostgreSQL; local copies are explicitly browser/profile/origin-specific. Workspace drafts must be saved before reload.
- Production still needs HTTPS origins, dedicated durable identity credentials/signing, independent authenticated TLS SMTP, approved provider/sender policy and real DNS proof/provider records. Live sending remains gated by backend policy and verified identities. No external deployment, push, purchase or publication occurred. Delivery history, bounce handling and campaign automation remain outside scope.
