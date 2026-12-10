# Verification — 9 December 2026

## Internationalization

- `npm --prefix apps/web test`: 20 passed (15 existing server/security tests and 5 locale/formatting tests). Includes the readiness logout outage/expired-session regressions.
- Catalog audit passed: 388 literal/static/error references checked, 450 English catalog entries. Stored errors, metadata, accessible labels, fallback, interpolation and denied storage are covered.
- `npm --prefix apps/web run build`: passed type checking and production bundle build. The pre-existing >500 kB advisory remains; final JS is approximately 593 kB / 183 kB gzip.
- `npm --prefix apps/web run test:e2e -- tests/ui.spec.ts tests/i18n.spec.ts`: final combined run **27 passed** (16 existing workflows, 11 new locale/time-zone/layout cases).
- Visually inspected the 390px pseudolocale template screen. Corrected header wrapping and the application selector wrapper; desktop appearance and mobile navigation regressions passed after the correction.
- `python3 scripts/verify_web_image.py --image relay360-i18n-web:ce88`: final image built, default and configured regular entry points served requests and stale-session logout; disposable containers removed.

## Viewer time zones

- Audit found one rendered real instant: message lookup's client `dataUpdatedAt`. Added full date/time/zone and preserved its ISO `datetime` value.
- Browser contexts verified Los Angeles/Kolkata date rollover for the same instant; New York spring gap and both instances of the repeated autumn hour.
- A MutationObserver checked all first-observed rendered timestamp values against each context's expected local date/time/zone. Locale switches retained the same instant and display zone.
- Pure tests additionally checked date-only preservation. Durations, backend payloads and API/stored instants remain unchanged. The client-only SPA has no server timestamp HTML to hydrate.

## Readiness preservation and limits

- `python3 scripts/test_sending_config.py`: 9 passed.
- `python3 scripts/test_sending_deployment.py`: passed valid settings plus six malformed-secret rejection cases.
- `python3 scripts/test_dashboard_identity.py`: 6 passed.
- `openspec validate --all --strict --no-interactive`: 17 items passed.
- `git diff --check`: passed.
- No Rust, public HTTP contract, shared UI package version or production setting was changed by this follow-up. No external email or live deployment occurred. The previous standalone capture smoke remains recorded in docs/PRODUCTION_READINESS.md; no sending implementation changed in this follow-up.
- See docs/LOCALIZATION.md for the full surface inventory and explicit remaining shared-component, hosted-identity, direct-JSON, unknown-diagnostic, native-browser and production-translation gaps.
