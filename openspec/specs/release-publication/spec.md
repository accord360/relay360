# release-publication Specification

## Purpose

Validate Relay360 application changes and publish reviewed deployable images with an immutable release handoff while preserving Infra-owned activation.

## Requirements

### Requirement: Repository validation
CI SHALL validate pull requests, main pushes and merge groups with Rust formatting/lint/tests including disposable PostgreSQL cases, web build/server/browser checks, workflow/configuration/spec checks and deployable container builds without publication or live provider credentials.

#### Scenario: Application change validation
- **WHEN** a pull request or main change runs CI
- **THEN** the validation jobs check contracts and images without publishing or deploying

### Requirement: Controlled application publication
CD SHALL require manual dispatch on canonical main and successful same-source CI before publishing native linux/amd64 application images to GHCR. Package write permission MUST be scoped to publication. The sending image MUST be included; API/web MUST be opt-in and infrastructure images MUST be excluded.

#### Scenario: Sender-only release
- **WHEN** an authorized operator dispatches the default release on main
- **THEN** the sending Docker target is published as ghcr.io/accord360/relay360-sending-api with the full source SHA tag

#### Scenario: Invalid release source
- **WHEN** publication is attempted from a different repository or branch
- **THEN** source validation fails before registry login/publication

### Requirement: Immutable Infra handoff
A complete release SHALL export component-to-manifest-digest references plus source commit/platform records and a job summary. Unknown, duplicate, missing or placeholder image pins MUST fail assembly. Publication MUST NOT mutate Infra or trigger a live deployment.

#### Scenario: Infra receives a release
- **WHEN** all selected images publish successfully
- **THEN** relay360-release includes release.json and source.json for review and manual Infra promotion

#### Scenario: Incomplete pin inventory
- **WHEN** an image pin is missing, duplicated or outside the bounded inventory
- **THEN** no complete release artifact is assembled
