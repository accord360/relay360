# Proposal

## Why
Relay360 has working API submission and status lookup but no browser surface. Add a dashboard limited to those capabilities with Auth360's console visual language and safe local connectivity.

## What Changes
- Add apps/web with React, TanStack Router and Query, composition for email/WhatsApp/SMS, and lookup by message ID.
- Consume the actual shadcn-based @accord360/ui package for its emerald console, controls, surfaces, navigation and responsive shell; Auth360 is visual reference only.
- Add a same-origin allowlisted API proxy and memory-only caller-provided API keys; no provider credentials, persistent browser secrets or fabricated account/history/usage features.
- Add a web service to full Compose, backed by the existing simulated API/PostgreSQL stack.
- Validate UI, proxy boundaries, production build and real local integration; transfer only dashboard changes to the regular checkout without overwriting unrelated edits.

## Capabilities

### New Capabilities
- `messaging-console`: Browser message composition and status lookup over the existing API.

### Modified Capabilities
None. Existing API wire contracts and runtime crate remain unchanged.

## Impact
New web app/proxy/container/tests, full Compose and dashboard docs. No accounts, signup, teams, billing, metrics or message listing API.
