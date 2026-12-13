## ADDED Requirements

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
