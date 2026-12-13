## MODIFIED Requirements

### Requirement: Shared appearance control
Relay360 SHALL use the shared Accord360 UI AppearancePicker with a keyboard-accessible Dark mode switch and Accent selector on the landing page and dashboard. Both roots SHALL share persisted mode and accent choices.

#### Scenario: System preference
- **WHEN** the device appearance changes without an explicit mode override
- **THEN** the shared theme follows the device

#### Scenario: Saved appearance
- **WHEN** a visitor enables dark mode and selects Indigo then reloads
- **THEN** dark mode and Indigo remain active
