## ADDED Requirements

### Requirement: Personal workspace
Relay360 SHALL provision exactly one default workspace named Personal Workspace for each verified identity on dashboard session resolution and assign its owner role to that user.

#### Scenario: Initial access
- **WHEN** a verified customer without a selected workspace opens the dashboard
- **THEN** their Personal Workspace is selected without manual setup

#### Scenario: Concurrent access and existing teams
- **WHEN** concurrent sessions resolve the same identity with existing memberships
- **THEN** they share one personal workspace and preserve existing memberships and any valid active team selection
