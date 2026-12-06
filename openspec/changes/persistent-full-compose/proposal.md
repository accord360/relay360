# Proposal

## Why
Compose is empty and the durable delivery host still reconstructs tenant identity from environment and policy from a file. Provide a reproducible persistent local stack while aligning concrete adapters with incoming/outgoing ownership.

## What Changes
- Add a full Compose profile with a PostgreSQL service with a named volume and health-gated API startup and credential-free simulated dispatch by default, preserving explicit ephemeral development.
- Replace the uncommitted SQLite backend with PostgreSQL; leave any existing local SQLite files untouched.
- Persist tenant/API-key fingerprint and sender/template/consent/suppression configuration with messages, receipts, claims and outcomes.
- Move HTTP and present operator handlers under incoming adapters; move database and provider implementations under outgoing adapters and remove redundant storage/providers crates.
- Keep core ports, application use cases, public HTTP entrypoints and SDK independent of concrete adapters.
- Verify isolated container startup, API behavior and recreation persistence without real sends.

## Capabilities

### New Capabilities
- `local-stack`: Persistent safe local operation and incoming/outgoing adapter boundaries.

### Modified Capabilities
None; the prior delivery change remains reviewable and its contracts are preserved.

## Impact
Adapter layout, workspace/build paths, durable configuration, API launcher, Docker/Compose, operator documentation and integration tests. No signup UI, paid service or live provider verification.
