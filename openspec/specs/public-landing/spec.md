# public-landing Specification

## Purpose

Provide a static bilingual product introduction at relay360cloud.com independently of customer identity, workspace and mail services.

## Requirements

### Requirement: Independent public site
The public build SHALL serve the bilingual landing page without console, session, proxy, simulation or sender dependencies.
#### Scenario: Visitor requests access
- **WHEN** a visitor selects the main action
- **THEN** they reach the existing Accord360 interest page with Relay360 selected
#### Scenario: No dashboard available
- **WHEN** the visitor loads the public page and switches language or appearance
- **THEN** the page works using static assets alone without any session request
