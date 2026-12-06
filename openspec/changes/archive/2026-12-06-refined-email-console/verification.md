# Verification — refined email console

- Normal `npm --prefix apps/web run build` passes TypeScript and Vite. Existing bundle-size advisory remains (about 544 kB before gzip); no dependency changes.
- All 12 Node server/auth/proxy/DNS/route checks pass. Local listen permission is required for the proxy fixtures.
- All 13 isolated Chrome browser checks pass: supported channel payloads, frozen uncertain retries, private routes, session-authorized workspace saves/viewer denial, browser-local persistence and truthful failures, editor tab/request behavior, appearance keyboard/persistence, automatic/searchable library and retry, per-library draft restoration, workspace switching and scoped draft restoration, sender guidance, narrow layout/menu and sticky save.
- The standalone fixture preview passes real browser navigation across templates/rendered preview, compose, lookup and settings; 390px layout, collapsed library and workspace menu work without horizontal overflow. No browser errors. Desktop, dark and mobile screenshots were visually inspected.
- Preview starts with `node scripts/preview_web.mjs` on loopback port 3171, serves the normal built assets and fixture data, reads no credentials and has no upstream proxy. Messaging and real workspace mutations are rejected. Preview template saves are memory-only; browser-local storage uses its separate origin.
- `openspec validate refined-email-console --strict` and whitespace checks pass. The change is left unarchived for review.
- No Rust, OpenAPI, auth implementation, database schemas or dependencies changed. The real hosted OIDC signup journey and Docker images were not rerun/rebuilt in this UI slice. Existing `.env` and `.env.example` edits were preserved. No containers were modified, restarted or reloaded, and no real email, commit, push or deployment occurred.

## Archive reconciliation
Older preview/proxy/tab/identity-delivery wording was reconciled with the implemented, verified workspace-session and independent-sender behavior before canonical sync. Existing scenario coverage is retained; no runtime behavior changed during reconciliation.
