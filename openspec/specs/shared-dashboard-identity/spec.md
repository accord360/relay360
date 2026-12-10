# shared-dashboard-identity Specification

## Purpose

Prepare Relay360 dashboard sign-in through the common Customer Identity service without guessing or activating unknown production configuration.

## Requirements

### Requirement: Confirmed issuer and distinct client
Preparation SHALL keep the chosen login host separate from the issuer and require issuer-matching HTTPS discovery. Relay360 MUST use its own OIDC client rather than the Auth360 platform client.
#### Scenario: Discovery mismatch
- **WHEN** supplied discovery has another issuer or incompatible endpoints
- **THEN** preparation fails without writing deployable configuration
#### Scenario: Reused platform client
- **WHEN** the supplied Relay360 client equals the platform client
- **THEN** preparation rejects it

### Requirement: Exact dashboard routes and private credentials
The registration plan SHALL use the supplied dashboard origin plus /auth/callback and / for logout return, code-only PKCE S256, client_secret_basic and verified directory membership. Deployable API/web files MUST require complete private inputs and MUST NOT overwrite existing state.
#### Scenario: Partial credentials
- **WHEN** a client id is supplied without the other required private inputs
- **THEN** no deployable configuration is written

### Requirement: Shared identity deployment independence
The shared-service overlay SHALL require explicit private configuration and MUST NOT force local identity services or alter transactional sending credentials. Existing session and workspace authorization SHALL remain enforced.
#### Scenario: Production-shaped fixture
- **WHEN** confirmed fixture discovery and distinct credentials are prepared
- **THEN** HTTPS sign-in retains secure opaque cookies, issuer/audience validation and workspace authority without a local identity-network requirement

### Requirement: Available local logout
The dashboard SHALL invalidate its local session and expire its cookie on same-origin POST /auth/logout without requiring successful identity checks. Logout MUST be idempotent for absent, expired or revoked sessions. Token revocation SHALL remain best effort; other protected routes MUST retain identity checks.

#### Scenario: Identity outage
- **WHEN** a signed-in browser logs out while introspection or UserInfo is unavailable
- **THEN** logout returns success, removes local authority and expires the session cookie

#### Scenario: Repeated logout
- **WHEN** a same-origin logout is repeated with an absent or expired session
- **THEN** it returns success and expires the cookie

#### Scenario: Cross-origin rejection
- **WHEN** a logout POST has an absent or different Origin
- **THEN** it is rejected without removing the local session
