## REMOVED Requirements
### Requirement: Independent public site
**Reason**: A static entry cannot share authenticated routing with the console.
**Migration**: Keep the last published web assets available while switching all routes to the regular Node image.

## ADDED Requirements
### Requirement: Unified web routes
The Relay360 web application SHALL serve a public bilingual home at / and a session-protected /dashboard from the same build and origin.
#### Scenario: Direct navigation
- **WHEN** an anonymous user opens or reloads the dashboard
- **THEN** the server returns them to the public home without serving private content
#### Scenario: Authenticated navigation
- **WHEN** a signed-in visitor opens the dashboard and reloads a supported nested route
- **THEN** the same app checks the session and renders the authorized route
#### Scenario: Invalid production configuration
- **WHEN** production authentication is explicitly selected with incomplete credentials or local delivery settings
- **THEN** the web process rejects startup before listening
