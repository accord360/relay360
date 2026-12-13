## Context
The landing page and dashboard mount separate theme roots.
## Goals / Non-Goals
Keep preferences consistent without changing the customer session or messaging API.
## Decisions
Use AppearancePicker on each root. Keep relay360-theme and add relay360-palette for both.
## Risks / Trade-offs
The switch selects explicit light or dark mode. System remains the default until overridden. Restore the prior lockfile and controls together for rollback.
