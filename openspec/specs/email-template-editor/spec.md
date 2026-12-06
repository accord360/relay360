# email-template-editor Specification

## Purpose

Provide a focused email template editing and rendering workflow that preserves unsaved work while allowing safe preview before connecting an API key.

## Requirements

### Requirement: Stateful accessible editor tabs
The editor SHALL provide keyboard-operable Build, Preview and Request body tabs for new drafts and opened templates. Build SHALL contain editing; a shared save action SHALL remain available across tabs and scrolling. Switching tabs SHALL preserve current form inputs and example values. Opening a new or saved draft SHALL start in Build.

#### Scenario: Switch tabs without losing edits
- **WHEN** a user edits a template, enters Preview and returns to Build
- **THEN** unsaved field values and example values remain available

#### Scenario: Keyboard navigation
- **WHEN** a focused tab receives arrow, Home or End keys
- **THEN** the corresponding tab becomes selected and its associated panel is accessible

### Requirement: Current automatic preview
Entering Preview SHALL automatically render current unsaved draft inputs using the public draft-preview operation. Example values SHALL be editable in Preview and trigger rendering updates. Preview SHALL display loading, validation and request failures, and obsolete requests SHALL never replace newer input results. Saved operations and sending SHALL retain their authorization.

#### Scenario: New anonymous draft
- **WHEN** a disconnected user enters Preview for a valid unnamed draft
- **THEN** the draft renders without saving, sending or requiring a key

#### Scenario: Invalid or unavailable preview
- **WHEN** example values are invalid or the preview request fails
- **THEN** Preview displays the error and permits correcting values or retrying

#### Scenario: Obsolete response
- **WHEN** an earlier request completes after the draft or example values have changed
- **THEN** only the result matching current inputs is displayed

#### Scenario: Saved draft edit
- **WHEN** a saved template is opened and edited before entering Preview
- **THEN** the unsaved contents render without modifying its saved version
