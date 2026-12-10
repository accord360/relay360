# Proposal

## Why

The maintained customer screens use inline English text and browser-default formatting, with no locale selection or catalog. Externalizing application text and explicitly using the viewer time zone enables future translations and makes timestamps consistent without changing messaging behavior.

## What Changes

- Add application-owned English catalogs, persistent English/pseudolocale selection, safe fallback and interpolation.
- Localize landing, dashboard navigation, compose/lookup, template editing/preview controls, onboarding and workspace settings, including accessible names and known errors.
- Format counts and real instants with Intl; explicitly detect the browser IANA zone and display a complete last-checked instant including zone.
- Test locale switching without losing drafts, catalog fallback, distinct zones, date rollover and DST.

## Capabilities

### New Capabilities

- `customer-ui-localization`: selectable locale, application catalogs, safe formatting and viewer-zone instants.

### Modified Capabilities

None.

## Impact

Application web source, tests and documentation only. No new shared UI package, backend contract, stored payload, production configuration or external email. Preserve existing readiness work.
