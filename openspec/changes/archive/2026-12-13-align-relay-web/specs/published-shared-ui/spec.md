## MODIFIED Requirements
### Requirement: Published dependency
The dashboard SHALL pin the shared @accord360/ui 0.7.0 release with lockfile integrity, using the repository release archive until registry publication.
#### Scenario: Clean authorized install
- **WHEN** the web build installs dependencies
- **THEN** it uses the pinned package without a sibling checkout

## ADDED Requirements
### Requirement: Product presentation
The web app SHALL provide bilingual email examples and consistent theme-aware branding across the landing page and console.
#### Scenario: Reduced motion
- **WHEN** a visitor requests reduced motion
- **THEN** the routing illustration remains static
#### Scenario: System appearance
- **WHEN** a visitor selects system mode and changes device appearance
- **THEN** the logo and favicon follow the device
