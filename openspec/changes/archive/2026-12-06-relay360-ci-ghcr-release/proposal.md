## Why
Relay360 lacks repository CI/CD despite owning the standalone sending image needed by Infra. Reviewed application changes need validation and a controlled GHCR digest handoff without deploying infrastructure.

## What Changes
- Add PR/main/merge-queue CI for Rust/database contracts, web/browser/server checks, configuration/OpenSpec/workflow validation and three deployable container builds.
- Add manual main-only GHCR publication after the same CI, defaulting to the sending image with optional API/web selection.
- Export validated immutable image pins and source provenance for Infra review; exclude databases, TLS proxy and mail fixtures.

## Capabilities
### New Capabilities
- `release-publication`: Validated manual application image publication with immutable Infra handoff.
### Modified Capabilities

## Impact
New GitHub Actions, standard-library release helpers/tests and release documentation. No source runtime, environment, dashboard edits or infrastructure changes. No commit, push, hosted workflow, package publication or deployment is executed in this task.
