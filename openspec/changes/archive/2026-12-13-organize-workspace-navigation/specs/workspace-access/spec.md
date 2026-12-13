## ADDED Requirements

### Requirement: Workspace navigation
Relay360 SHALL expose a settings overview and separate authenticated destinations for members, branding, domains and API keys under Workspace.

#### Scenario: Management navigation
- **WHEN** an owner or admin opens a workspace destination
- **THEN** the selected page survives reload and the sidebar identifies the current destination

#### Scenario: Limited access
- **WHEN** a viewer or editor visits settings
- **THEN** branding is read-only and management forms remain inaccessible even through direct links
