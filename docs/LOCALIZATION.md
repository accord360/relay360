# Customer UI localization and viewer time

Relay360's application-owned React UI supports English (`en`, default) and an expanded accented test locale (`en-XA`, **Pseudo (test)**). No production translation language was requested or shipped. The Language selector is available on the public home page and in dashboard header actions. It stores only the locale ID under `relay360.locale.v1`; invalid preferences default to English. If storage is denied, selection works in memory. Changes rerender the existing application without remounting the router, clearing drafts or changing workspace/session authority.

## Coverage and ownership

| Maintained entry point | Application-owned coverage |
| --- | --- |
| Public `/` | Landing content, sign-in/dashboard links, language selector, appearance trigger, document language/title/description |
| `/dashboard` | Navigation, delivery-mode guidance, API connection dialog, compose fields/validation, request/receipt/status explanations, saved-template controls |
| `/dashboard/lookup` | Lookup controls/errors/statuses, refresh guidance, complete last-checked date/time/zone |
| `/dashboard/templates` | Workspace/browser library, editor tabs/fields, accessible names, preview controls, local errors/notices, counts |
| `/dashboard/settings` and onboarding | Workspace/team controls, roles, sender/domain readiness, branding/key/invitation controls and notices |
| `/dashboard/guide` | Application guide copy and status explanations |

Legacy links reach these same dashboard screens. The fixture preview uses the same source UI and locale mechanism; fixture service diagnostics are development-only. The independent sending deployment has no customer UI and remains unchanged.

Customer-authored names, template subjects/bodies/values, branding/footer, recipients, credentials, URLs, IDs, enum values, HTTP examples and queued request bodies remain data. Locale selection does not translate, rewrite or resubmit them. Server-rendered email previews remain authoritative. Known application auth/proxy messages and client error/help messages are in the catalog; unknown backend/provider/browser diagnostics pass through verbatim rather than guessing a translation or changing the API contract.

The published `@accord360/ui@0.5.0` package owns the appearance popover, System/Light/Dark choices, shell navigation copy and LanguageSwitcher. Relay360's SharedUIProvider supplies the selected locale and shared-message pseudolocalization using the existing host formatter; controls and portals therefore follow the app preference. App catalogs, locale storage and viewer time-zone rules remain Relay360-owned. No component or library styling is copied. The hosted Auth360 sign-in/signup/recovery UI and direct server JSON diagnostics are separate surfaces, not translated by the SPA. Browser-native validation text follows browser settings. RTL and linguistic review are not established by the test locale.

## Message catalogs

`apps/web/src/locales/en.json` is the application-owned English source catalog. English source text is the message ID (gettext-style); translated values belong in catalogs rather than shared components. `t(source, values)` resolves the current locale, uses English for missing entries, and inserts named placeholders **after** translation. Unknown diagnostic text is preserved. Pseudolocalization expands/accent-marks catalog text while leaving inserted values intact. It is a test tool, not a translation.

Use complete messages with named fields, such as `t("{workspace} settings", { workspace: name })`. Render customer content directly. Local errors and notices retain English source text in state and are localized at display time, so switching language also updates an existing error. `sourceText` creates English interpolated notices; the resolver recognizes only explicit catalog templates and reconstructs their named values without keeping a credential cache. Existing rich JSX prose uses catalogued text segments around markup/code; future languages may require restructuring those into richer messages for natural word order.

Every component that renders translated text subscribes with `useLocale()`. Add a source key and its English value when adding copy. `node scripts/check-i18n.mjs` (from `apps/web`) checks literal references, static label/status descriptors, local error messages, rendered JSX, accessible display attributes and direct browser-default `toLocale*` calls. `--write` adds missing literal references for review; it does not infer new languages or translate customer data. The audit is deliberately not a proof that arbitrary dynamic server strings are translated.

To add a real language later, provide a reviewed catalog, register its supported locale and catalog selection in `i18n-core.mjs`, map its Intl locale, add shared-message overrides in SharedUIProvider and a LanguageSwitcher option, and test interpolation, plurals, layout and accessibility. The current `en-XA` formatter maps to English. Missing translated entries fall back to English; tests exercise partial-catalog fallback. No third-party translation service or dependency is introduced.

## Date/time audit and contract

The maintained customer UI currently renders one real instant: React Query's message lookup `dataUpdatedAt` (**Last checked**). It is a client check time, not a provider delivery timestamp. It now displays a full date, time and time-zone abbreviation/offset, with the unchanged ISO instant in a semantic `<time datetime>` attribute.

`formatInstant` calls `Intl.DateTimeFormat().resolvedOptions().timeZone` in the viewer browser on rendering and supplies that IANA zone explicitly to `Intl.DateTimeFormat`. It never uses a Node/server time zone. The SPA server sends an empty root rather than timestamp HTML; no timestamp renders until client query data is present, and locale selection is read before React's initial render. There is no server-rendered time or hydration substitution to flash the wrong zone. Date-only `YYYY-MM-DD` strings are preserved, not interpreted as UTC instants. Stored/API timestamps and durations are not converted or rewritten. Expiry periods, polling intervals and timeouts remain durations. Future real-instant UI must use this formatter with an actual instant, not a date-only value or duration.

Dynamic character/template counts use `Intl.NumberFormat` through `formatNumber`. Source limits and durations inside prose are catalog copy. The formatter does not alter API payload numbers or identifiers.

## Verification

```sh
npm --prefix apps/web test
npm --prefix apps/web run build
npm --prefix apps/web run test:e2e -- tests/i18n.spec.ts tests/ui.spec.ts tests/shared-ui.spec.ts
python3 scripts/test_sending_config.py
python3 scripts/test_sending_deployment.py
python3 scripts/test_dashboard_identity.py
openspec validate --all --strict --no-interactive
```

The pure runtime tests cover default/unsupported/missing locale fallback, denied storage, placeholder and credential preservation, date-only preservation, explicit-zone rollover and both DST transitions. Browser tests cover preference persistence, metadata/accessibility, in-memory selection, stored error rerendering, compose/template draft preservation, exact simulated payload/key values, workspace/guide controls and 390px layouts. Separate browser contexts verify Los Angeles/Kolkata date rollover and New York's spring gap and repeated autumn hour, including the first observed timestamp render and unchanged ISO value. No production identity, cluster, SMTP endpoint or external recipient is used.
