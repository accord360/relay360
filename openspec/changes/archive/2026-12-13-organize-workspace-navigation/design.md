## Context
The settings screen combined several unrelated forms with different access requirements.
## Goals / Non-Goals
Support direct links and mobile navigation. Retain the existing workspace selector and backend authorization.
## Decisions
Keep the existing URL for the overview and invitation links. Share destination labels and role filtering between sidebar and overview. Render one form group per destination.
## Risks / Trade-offs
Direct URLs bypass menu filtering. Check role access on the page and retain all server-side checks.
