# workspace-email-identity Specification

## Purpose

Provide reusable workspace email branding and control proofs for customer-owned sending domains, without registrar operations.

## Requirements

### Requirement: Workspace branding
Workspace administrators SHALL configure reusable logo URL, primary color, footer and default sender. Preview MUST reflect current branding with safe HTML isolation. Saved-template sends SHALL snapshot branding at acceptance, preserving accepted content on later changes and replays.

#### Scenario: Branded draft
- **WHEN** a workspace draft is previewed
- **THEN** the workspace logo, color, footer and sender appear alongside its unsaved content

### Requirement: Owned domain connection
Administrators SHALL connect domains they already control and receive an unpredictable tenant-bound TXT challenge and DNS guidance. Verification MUST query authoritative DNS and expire after seven days. No shopping, registration, transfer or registrar integration is provided.

#### Scenario: Correct proof
- **WHEN** authoritative DNS contains the exact current challenge
- **THEN** the domain receives time-bounded verification evidence

#### Scenario: Missing or failed DNS
- **WHEN** the proof is absent or DNS lookup fails
- **THEN** verification is not granted and a previous verification cannot be extended

### Requirement: Verified live sender gate
Live workspace sends MUST use an operator-provisioned sender matching the workspace default sender and a currently verified workspace domain. The gate MUST run at acceptance and dispatch.

#### Scenario: Unverified sender
- **WHEN** a live workspace send uses an unverified domain, expired proof or mismatched sender
- **THEN** acceptance is rejected or the queued job is suppressed before provider submission

### Requirement: Branding snapshots
HTML saved-template sends SHALL include the workspace logo, primary color and footer; plain-text saved-template sends SHALL include the footer. Raw caller-authored API content MUST remain unchanged.

#### Scenario: Branding changes after acceptance
- **WHEN** branding changes after a saved-template message is accepted and that request is replayed
- **THEN** the original receipt and rendered snapshot are preserved
