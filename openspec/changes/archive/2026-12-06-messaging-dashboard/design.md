# Design

## Context
The existing API exposes POST /v1/messages and GET /v1/messages/{messageId}, with tenant bearer authentication and no list/account/usage endpoints. Full runs a simulated API and PostgreSQL. The Auth360 platform console is the concrete visual reference.

## Goals / Non-Goals
Goals: practical composition/lookup, matching Auth360's restrained emerald console, safe browser credentials and visible regular-checkout edits.
Non-goals: account login, signup, team/billing/metrics/history, new backend APIs or runtime refactoring.

## Decisions
- Use React + Vite with official code-based TanStack Router setup and TanStack Query mutations/reads. A small route tree avoids generated routing overhead for three views. Verify current official docs and pin the npm lockfile.
- Consume ThemeRoot, ConsoleShell, NavGroup/NavItem, PageHeader, Cards, StatusBadge, Button and form controls from the actual shadcn-based @accord360/ui package. Auth360 is a read-only visual reference; its code/theme and a parallel shadcn foundation are not copied. Relay CSS owns only messaging-specific layout, referencing shared tokens.
- Add a Node static host and allowlisted same-origin API proxy. Caller enters a Relay360 API key held only in React memory. No API/provider key is supplied to the web container or Vite build; only upstream origin and declared delivery mode are server configuration.
- Connection validates auth via a valid missing-message lookup (404 is authenticated). Disconnect/key change clears Query cache and unmounts draft/results. GET query keys contain a non-secret session counter, never the API key. No local/session storage, cookies or service worker persists credentials.
- POST retries are disabled automatically. Capture a frozen submission/key on first attempt and expose an explicit same-request retry; editing requires a new message/key. Status lookup is explicit, with optional bounded polling while queued/unknown, never automatic resend.
- Full adds a web service on loopback 3000, health-gated on API. Local development uses the same proxy under Vite; production serves built assets. CSP, no-store API responses, body/time limits, no redirects, and exact route/method allowlisting constrain the bridge.

- Install a versioned built tarball from the owning Accord360 UI project through file:vendor package metadata, with lock integrity and provenance hash. Check the artifact into Relay360 so clean/Docker installs need no sibling filesystem. An explicit update script imports future artifacts; nothing is published.

## Risks / Trade-offs
- No sender/template discovery endpoint → label bundled simulation presets clearly, permit manual aliases and parameter JSON, and leave provider policy authoritative.
- Session keys are visible to the user's own browser/network tools by necessity → use only caller-supplied API credentials, never expose provider secrets; reload/disconnect clears them.
- No server message list → retain only current receipt and ID lookup; no pretend history or metrics.
- Default simulated acceptance is not recipient delivery → show the declared environment and precise status language throughout.

## Migration Plan
Add web without changing Rust/runtime or API schemas. Validate in an isolated full Compose project with simulation, then copy only dashboard-task edits into the regular checkout after comparing recorded baseline hashes. Preserve unrelated/ignored files and do not commit or push.
