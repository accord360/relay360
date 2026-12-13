## MODIFIED Requirements

### Requirement: Published dependency
The dashboard SHALL declare exact @accord360/ui 0.6.0 from the configured GitHub Packages scope with published integrity and no local-archive fallback.
#### Scenario: Clean authorized install
- **WHEN** a caller has package-read access and runs the normal install
- **THEN** the shared package is resolved through GitHub Packages rather than vendor files
