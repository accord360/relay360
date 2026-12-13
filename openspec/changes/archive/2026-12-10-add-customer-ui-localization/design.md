# Design

## Context

The React SPA owns all maintained customer screens. There is no existing locale mechanism. Node serves an empty root and English metadata, not timestamp HTML. The only rendered real instant is message lookup's last-check time. Durations and limits are explanatory text; email/template/branding values are customer data. The installed UI package allows labels for its shell and appearance trigger, but its appearance popover text is internal.

## Goals / Non-Goals

Add application localization without resetting React state, adding dependencies, migrating shared components, changing authentication or messaging payloads, or implementing production translations. No backend language negotiation or external hosted identity changes.

## Decisions

- Use English source message IDs (gettext-style) with an explicit application catalog, runtime pseudolocalization and English fallback. Named placeholders keep variable values outside transformed text. Unknown external diagnostics pass through verbatim; known application server messages are catalogued.
- Subscribe rendering components to a small external locale store with useSyncExternalStore; locale changes rerender in place rather than remounting the router or resetting drafts. Persist only a supported locale identifier. Storage failure falls back to in-memory operation.
- Catalog stored local error/notice source messages and resolve them at display time. Interpolated stored notices are recognized against catalog templates, preserving their variable values without retaining credentials in a separate cache.
- Use Intl.NumberFormat and Intl.DateTimeFormat with the browser's resolved IANA zone explicitly. The client-only SPA renders no timestamp until query data is present; no server timestamp or hydration substitution is introduced. Document title/lang/description update before paint.
- Reuse the installed shared controls and their public label props. Report appearance popover internals as a package-owned localization gap rather than copying or replacing the component.

## Risks / Trade-offs

- English source IDs change with copy: catalog checks flag uncatalogued text and new languages must follow source changes.
- Unknown server/provider diagnostics and browser-native validation remain outside application translations; preserve diagnostic meaning and document coverage.
- Pseudolocalization verifies expansion and interpolation, not linguistic quality or RTL support. Only English and a test locale are shipped.
- The page has static English metadata before JavaScript; client metadata updates before React paint. There is no SSR/hydrated date text.
