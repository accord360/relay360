## Why
Recipients need a way to stop subsequent mail across senders and providers, including queued messages.
## What Changes
Offer a public confirmation link on email and persist opt-outs across process restarts.
## Capabilities
### Modified Capabilities
- `message-delivery` adds tenant-wide email opt-out.
## Impact
PostgreSQL, provider rendering, policy, public HTTP contract and deployment configuration change.
