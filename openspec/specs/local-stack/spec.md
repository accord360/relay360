# local-stack Specification

## Purpose

Run the complete current messaging stack locally with durable business state, safe simulated dispatch and clear adapter ownership.

## Requirements

### Requirement: Persistent full profile
The full Compose profile SHALL start the API and current background dispatcher using PostgreSQL with a named database volume by default, and wait for database health before API startup. It SHALL preserve messages, receipts, claims, provider identifiers, statuses, tenant identity, authentication fingerprints and policy through container recreation.

#### Scenario: Recreate full stack
- **WHEN** an accepted message is submitted again after containers are recreated
- **THEN** the original receipt and current status are readable and changed payloads conflict

#### Scenario: Durable policy and identity
- **WHEN** persisted policy differs from the bootstrap seed or startup supplies a different tenant/key
- **THEN** bootstrap does not overwrite persisted policy and mismatched identity is rejected

### Requirement: Safe credential-free operation
Full SHALL default to explicit simulated provider acceptance without live provider credentials or external provider requests. Simulated messages SHALL never be reported as delivered. Live mode SHALL require explicit configuration. Deliberate ephemeral development SHALL remain available.

#### Scenario: Safe default send
- **WHEN** a valid default full-profile message is dispatched
- **THEN** it records simulated acceptance as submitted and no external provider is contacted

#### Scenario: Recovery of interrupted work
- **WHEN** a previously claimed attempt survives restart
- **THEN** it remains unknown and is not automatically resent

### Requirement: Incoming and outgoing ownership
Incoming adapters SHALL own HTTP and existing operator input handling. Outgoing adapters SHALL own concrete persistence, database connections and third-party clients. Core SHALL own domain types and repository/provider ports. Use cases and SDK SHALL not depend on concrete adapters.

#### Scenario: Existing clients after reorganization
- **WHEN** direct HTTP or SDK callers use the existing public endpoints
- **THEN** requests, responses, authorization and delivery behavior remain compatible
