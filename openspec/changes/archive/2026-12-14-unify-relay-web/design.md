## Context
The existing router supports both pages. A separate static entry cannot participate in session-aware navigation.
## Goals / Non-Goals
Keep a public home and private console in one build. Preserve local development workflows and independent mail infrastructure.
## Decisions
Use the existing Node route guard and TanStack beforeLoad. Reject partial production identity and non-live delivery settings. Use empty durable sender policy for initial workspace rollout.
## Risks / Trade-offs
The web host cannot attest the API policy. Verify the private API and its stored policy separately. Keep previous static hosting until new-origin tests pass.
