# Tasks

## 1. Dashboard
- [x] 1.1 Build TanStack React composition, connection and lookup views using the actual shared Accord360 UI components/theme with Auth360 as visual reference, verify conditional inputs, retries, statuses and responsive browser interaction.

## 2. Local integration
- [x] 2.1 Add restricted proxy/static host and web container/full Compose wiring, verify proxy boundaries, build and actual API submission/status flows without live sends, and document configuration/security limits.

## 3. Delivery
- [x] 3.1 Validate OpenSpec, builds, browser checks and Compose health; copy only task edits to the regular checkout with collision checks and verify resulting file/config parity.

## Verification evidence

- Current official TanStack Router/Query docs were checked; Vite React setup, TypeScript and production build pass.
- The final @accord360/ui 0.1.0 artifact matches the sibling source artifact byte-for-byte: SHA-256 ddaa2909bd5bf08fc3f41f0a7182eb7aa81cbc3201b2727003e8ac28aee06b69. Lockfile SHA-512 integrity also matches. The explicit artifact update command and clean npm ci/build were verified.
- Shared shadcn-based ThemeRoot/ConsoleShell/navigation/cards/status/buttons/controls are consumed from the real package and its theme.css; no shared Auth360 foundation or parallel shadcn setup remains in Relay.
- Four loopback proxy tests pass: caller-key forwarding, route/method/origin/header allowlists, redirects, body limit and content type.
- Six headless Chrome fixture tests pass: eleven composition shapes, exact retry/no automatic POST retry, lookup/errors, disconnect/reload storage clearing, malformed inputs, mobile/dark behavior and shared-package desktop/mobile presentation. Screenshots were inspected.
- Final-artifact Docker build and isolated full launch pass with web/API/PostgreSQL all healthy. Real browser flows submit promotional email, WhatsApp marketing and SMS via the proxy/API; PostgreSQL confirms exactly three simulated provider IDs and submitted outcomes. No real recipients/providers were contacted.
- Web container environment has no API key, provider secret or database password; browser storage remains empty. Isolated containers/network/database volume were cleaned up.
- Both Compose configurations, strict OpenSpec validation and diff whitespace checks pass. Rust/runtime and public API contracts were not changed for the dashboard.
- All 34 dashboard-task files (7 existing updates and 27 additions) were copied to the regular checkout after baseline collision checks, preserving earlier/unrelated edits and ignored data. File parity passed.
- In the regular checkout, clean offline npm ci, production build, four proxy tests, both Compose configs and strict OpenSpec validation passed. The shared artifact checksum matches the final sibling artifact. No containers were started there; no commit/push was made.
