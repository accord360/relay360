## Context
Both routes use the same locale store and shared controls.
## Goals / Non-Goals
Translate interface messages and preserve user content, sessions and timestamps.
## Decisions
Keep the locale storage key. Map unsupported preferences to English. Format Hindi dates and numbers with Intl.
## Risks / Trade-offs
Longer labels may wrap. Exercise narrow layouts and check placeholders across catalogs.
