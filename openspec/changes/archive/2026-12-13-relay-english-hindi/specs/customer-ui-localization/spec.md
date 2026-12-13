## MODIFIED Requirements

### Requirement: Selectable application locale
The application SHALL default to English and offer exactly English and Hindi with persistent selection on public and authenticated customer screens. Invalid/unavailable preferences and missing translations MUST fall back to English. Locale changes MUST update rendered labels and accessible names without clearing drafts, workspace state or sessions.

#### Scenario: Locale preference
- **WHEN** the viewer selects Hindi and reloads or navigates
- **THEN** application-owned text uses that locale and the preference persists

#### Scenario: Preference unavailable
- **WHEN** browser storage is unavailable or contains an unsupported locale
- **THEN** the application remains usable in English and locale selection works in memory

#### Scenario: Missing translation
- **WHEN** a translated message is absent
- **THEN** its English message is rendered

### Requirement: Safe application text and data boundaries
The application SHALL catalog its maintained customer labels, accessible names, local errors and explanatory text with interpolation for variable content. Locale selection MUST NOT translate API identifiers, customer-authored email/branding, credentials, URLs or submission payloads. Shared-component internals and external identity UI SHALL remain independently owned.

#### Scenario: Localized workspace composer
- **WHEN** a viewer using Hindi composes or previews an email
- **THEN** controls are localized while names, email content and the API request retain their original values
