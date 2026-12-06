# workspace-access Specification

## Purpose

Let verified customers share isolated Relay360 workspaces without using programmatic sending credentials for dashboard sign-in.

## Requirements

### Requirement: Verified external sign-in
Relay360 SHALL use a dedicated Auth360 Customer Identity directory and hosted code flow with PKCE, state and nonce. It MUST bind local users to issuer and subject, require verified email, and keep tokens out of browser storage.

#### Scenario: Successful callback
- **WHEN** a valid bound code exchange supplies verified identity claims
- **THEN** Relay360 creates an opaque cookie session and resolves the same local user on subsequent sign-ins

#### Scenario: Invalid or replayed callback
- **WHEN** state, binding, nonce, signature, issuer, audience or expiry validation fails or state is reused
- **THEN** no session is issued

### Requirement: Workspace roles and isolation
Relay360 SHALL persist many-to-many workspace memberships. Owners manage members; owners and admins manage settings and keys; editors additionally send and save templates; viewers read only. Every protected request MUST check current membership and derive its tenant from that membership.

#### Scenario: Onboarding and selection
- **WHEN** a signed-in customer creates a workspace
- **THEN** they become its owner and can select it independently of other memberships

#### Scenario: Cross-workspace access
- **WHEN** a nonmember supplies another workspace identifier or a viewer attempts a write
- **THEN** the request is rejected without exposing workspace data

#### Scenario: Removed member
- **WHEN** an owner removes a member
- **THEN** that member's next request loses access even with an existing dashboard session

### Requirement: Programmatic access and public preview
Relay360 SHALL preserve tenant-scoped sending keys, support workspace key creation and revocation, and preserve key-free unsaved draft preview with Build and Preview tabs. Shared controls and themes MUST come from Accord360 UI.

#### Scenario: Key revocation
- **WHEN** a workspace administrator revokes a key
- **THEN** the next programmatic request with it is rejected

#### Scenario: Unsaved draft
- **WHEN** a visitor changes draft inputs and opens Preview
- **THEN** the preview reflects unsaved inputs without a sending key

### Requirement: Independent identity operations
Auth360 verification, signup and recovery SHALL use an explicitly configured mail transport independent of Relay360 dashboard/OIDC authentication. Direct SMTP SHALL remain supported; optional Relay360 transport SHALL use the independent service-key sending API.

#### Scenario: Relay360 unavailable
- **WHEN** Relay360 dashboard or hosted sign-in is unavailable
- **THEN** configured direct SMTP or the independent service-key sender can still deliver challenges
