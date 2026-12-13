## Context
The API already resolves users by issuer and subject when reading the customer profile.
## Goals / Non-Goals
Remove manual onboarding while retaining teams, invitations and sender authorization.
## Decisions
Serialize on the user upsert. Create the workspace, owner membership and unique mapping in one transaction. Use the returned ID only when no workspace is selected.
## Risks / Trade-offs
Existing accounts receive a workspace on next session load. Matching names never grant access or identify an existing workspace. The additive mapping can remain during rollback.
