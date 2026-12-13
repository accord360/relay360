# Published Accord360 UI consumer verification — 2026-12-10

## Actual published dependency
- Dashboard dependency is exact `@accord360/ui: 0.5.0`; project npm scope maps to https://npm.pkg.github.com.
- Authenticated registry metadata confirmed version 0.5.0 and official tarball `https://npm.pkg.github.com/download/@accord360/ui/0.5.0/9661e8dcbda896392952f22eb746a05724f7bcf3`.
- The generated lockfile records that registry URL and `sha512-qwI8+P+aVlpYJHgpIgHL9+aA9ib5Tx7MK/5Epx3LOUEtu3Fy9nyBDyiO78jlVfUNTziA1Dv3z+xtmcrIXr95uw==`, matching the authoritative publication manifest from successful release run 48558334714 and tag v0.5.0/source 56d1c7ba26ac73b161331894f674b3298611615a.
- A normal `npm ci --ignore-scripts --no-audit --no-fund` succeeded using a newly created, asserted-empty npm cache (`relay-ui-clean-registry-i9xk1bcq`), installed 0.5.0 and left the lockfile unchanged. No file/archive resolution remains in the lockfile.
- Initial GitHub CLI credentials received a registry 403 for missing package scopes. A matching published archive was used only for provisional dependency resolution/local checks. After the user configured npm authentication, official metadata and a clean authenticated install replaced that provisional state. The final implementation has no vendored fallback; old archives/provenance are removed, and update:ui accepts published versions only.

## Local application checks
- TypeScript/Vite build passed with the published package. Existing bundle-size advisory remains (approximately 598 kB JS before gzip).
- Twenty server/locale unit checks and the English catalog audit passed.
- Twenty-eight browser tests passed across ui.spec.ts, i18n.spec.ts and shared-ui.spec.ts: tenant/role restrictions, draft/library/workspace state, Build/Preview/Request body ordering and unsaved rendering, saved-template sending/retries, branding guidance, keyboard appearance selection/persistence/system following, narrow layouts, locale persistence/storage denial, IANA/DST date handling and shared translated portal language/focus.
- Shared runtime imports include ThemeRoot, ModeSwitcher, ConsoleShell/navigation, Button/Card/fields/badges, editor Tabs parts and the new published LanguageSwitcher. A thin SharedUIProvider binds the host locale/pseudo messages to the library provider; app catalogs, persistence and browser time logic remain app-owned. No UI control or library styling is copied into Relay360.

## Container and workflow checks
- The normal web Dockerfile built successfully with the user's existing per-user npm login supplied as a BuildKit `npmrc` secret; the image uses the normal production build command. Default and configured SaaS modes started and served requests in disposable containers. The user's running services were not recreated or deployed.
- Final image inspection verified unprivileged `node`, no NODE_AUTH_TOKEN/NPM_TOKEN/npm-user-config runtime environment, and no npm auth config, secret mount, temporary npm-auth file or vendor fallback in runtime paths. Credentials stay in BuildKit secret/tmpfs mounts during dependency installation, never ARG/ENV/COPY or runtime layers.
- Four release-boundary tests and six dashboard-configuration tests passed. Actionlint 1.7.12 from its checksum-verified official release passed; Python syntax checks and git diff whitespace checks passed.
- CI/CD references the explicitly selected org secret GH_PACKAGE_READ_WRITE only on npm installation and web-image secret input. Reusable CI declares that secret and CD passes it explicitly. Secret eligibility for accord360/relay360 was confirmed through repository org-secret metadata; no secret value was read or printed. Package access was not changed.
- Remote GitHub Actions execution is still unverified: no workflow was pushed/dispatched, package published, or deployment performed. A future authorized remote run must confirm the existing secret's workflow execution context. Local registry access and the local secret-mounted Docker build are fully verified.

## Preservation and review boundaries
The checkout started on main with unstaged production-readiness/localization work and untracked locale files. No branch change, reset, staging or commit was performed. Ten unrelated tracked-file diffs (server auth/tests, composition/customer/template/style code, existing deployment docs and sending hardening) were checked byte-for-byte against the initial diff snapshot and preserved. Existing package test scripts, CI hardening/localization hooks and README localization guidance remain intact. Locale changes in this migration are limited to using the shared LanguageSwitcher/provider and adding its two option labels to the existing catalog. This task's changes remain unstaged with the existing work rather than folding those transfers into a new commit.

The user subsequently requested a commit of all genuine Relay360 changes. The combined-state quick checks were rerun, and the transferred readiness/localization work is included in a cohesive local-main checkpoint. The earlier unstaged-only boundary above records the migration's original handoff, not the final checkpoint status.
