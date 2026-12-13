## Context
The existing web entry starts a session provider and includes the console.
## Goals / Non-Goals
Serve public content at relay360cloud.com independently of dashboard activation. Leave infrastructure and DNS to the hosting owner.
## Decisions
Share presentation components and select only public translations during bundling. Link to Accord360 interest registration. Forbid network connections through the page CSP.
## Risks / Trade-offs
The hosting layer must isolate this root from other applications. Verify public asset paths and absent session, proxy and sample behavior before publication.
