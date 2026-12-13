# Consume published Accord360 UI

## Why
Relay360 consumes a vendored 0.4.1 archive although the shared library's verified 0.5.0 release is published privately in GitHub Packages. Consumer installation and secure builds must use the registry.

## What Changes
Pin @accord360/ui 0.5.0, route only the Accord360 npm scope to GitHub Packages, replace the tarball updater, and pass package credentials only during npm installation/BuildKit. Preserve existing shared controls and bridge host locale to the published i18n primitives without replacing app state or catalogs. Preserve all preexisting production/localization edits and do not fold them into an unrelated commit.

## Capabilities
### New Capabilities
- `published-shared-ui`: Registry-based shared components with private package installation/build boundaries.

## Impact
Dashboard dependency/lock, build and CI configuration, shared locale integration and docs. No deployment, push, package publication or package-access changes. Local registry access is initially denied for missing token scopes; use the verified published archive only for explicitly distinguished local verification if needed.
