## MODIFIED Requirements

### Requirement: Stateful accessible editor tabs
The editor SHALL provide keyboard-operable Build, Preview and Request body tabs for new drafts and opened templates. Build SHALL contain editing; a shared save action SHALL remain available across tabs and scrolling. Switching tabs SHALL preserve current form inputs and example values. Opening a new or saved draft SHALL start in Build.

#### Scenario: Switch tabs without losing edits
- **WHEN** a user edits a template, enters Preview and returns to Build
- **THEN** unsaved field values and example values remain available

#### Scenario: Keyboard navigation
- **WHEN** a focused tab receives arrow, Home or End keys
- **THEN** the corresponding tab becomes selected and its associated panel is accessible
