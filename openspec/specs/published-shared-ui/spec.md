# published-shared-ui Specification

## Purpose

Consume the published shared Accord360 UI package with secure private-registry builds while preserving customer workflows and locale state.

## Requirements

### Requirement: Published dependency
The dashboard SHALL pin the shared @accord360/ui 0.7.0 release with lockfile integrity, using the repository release archive until registry publication.
#### Scenario: Clean authorized install
- **WHEN** the web build installs dependencies
- **THEN** it uses the pinned package without a sibling checkout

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

### Requirement: Product presentation
The web app SHALL provide bilingual email examples and consistent theme-aware branding across the landing page and console.
#### Scenario: Reduced motion
- **WHEN** a visitor requests reduced motion
- **THEN** the routing illustration remains static
#### Scenario: System appearance
- **WHEN** a visitor selects system mode and changes device appearance
- **THEN** the logo and favicon follow the device
