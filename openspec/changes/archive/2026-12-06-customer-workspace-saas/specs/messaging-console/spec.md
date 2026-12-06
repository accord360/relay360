## MODIFIED Requirements

### Requirement: Safe connection and local operation
The console SHALL keep caller-provided API keys only in tab memory, never bundled or stored persistently. Its proxy SHALL allow only supported message/template routes with caller credentials or a current authorized workspace session, and SHALL never expose provider/server credentials. Full Compose SHALL expose the web app locally with the existing simulated API.

#### Scenario: Disconnect or refresh
- **WHEN** the user disconnects or reloads
- **THEN** the key and credential-associated cached results are cleared

#### Scenario: Unsupported proxy route
- **WHEN** a request targets a different upstream route or cross-origin browser mutation
- **THEN** it is rejected without forwarding credentials
