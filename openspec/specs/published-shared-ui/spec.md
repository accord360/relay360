# published-shared-ui Specification

## Purpose

Consume the published shared Accord360 UI package with secure private-registry builds while preserving customer workflows and locale state.

## Requirements

### Requirement: Published dependency
The dashboard SHALL declare exact @accord360/ui 0.5.0 from the configured GitHub Packages scope with published integrity and no local-archive fallback.
#### Scenario: Clean authorized install
- **WHEN** a caller has package-read access and runs the normal install
- **THEN** the shared package is resolved through GitHub Packages rather than vendor files

### Requirement: Build-only credentials
Package credentials MUST be confined to installation and ephemeral BuildKit secrets and MUST NOT enter source, image layers or runtime configuration.
#### Scenario: Container build
- **WHEN** the dashboard image installs private dependencies
- **THEN** a required secret mount supplies authentication only during installation

### Requirement: Shared controls preserve app workflows
The dashboard SHALL use shared components for existing editor tabs and appearance controls while preserving drafts, tenant authority, branding and locale/time-zone state.
#### Scenario: Switch editor and appearance modes
- **WHEN** a signed-in author switches Build, Preview, Request body or appearance/locale controls
- **THEN** the current inputs and authorization remain intact and shared controls use the host locale
