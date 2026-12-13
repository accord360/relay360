## ADDED Requirements

### Requirement: On-demand editor tools
Relay360 SHALL give Compose and Email templates the available content width and offer request preview and saved template browsing in dismissible drawers.

#### Scenario: Inspect a draft
- **WHEN** the author opens request preview and dismisses it
- **THEN** the draft remains unchanged and no message is sent

#### Scenario: Browse templates
- **WHEN** the author opens Browse templates and selects a saved template
- **THEN** the drawer closes and the selected template opens in the editor

#### Scenario: Keyboard dismissal
- **WHEN** the author presses Escape in a drawer
- **THEN** focus returns to the opening button
