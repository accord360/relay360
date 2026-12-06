# Design

## Context
The existing template editor uses a sending-key sentinel for both caller-key and workspace access. The user superseded public Draft Studio: root is a public landing page, all dashboard pages require a customer session, and local Auth360 must be activated.

## Goals / Non-Goals
Separate sending credentials from editing authority. Preserve server tenant isolation, user inputs and independent identity recovery. No group/organization synchronization, external deployment or live email.

## Decisions
- Use explicit workspace identity and role for editor requests, never the sending key. Signed-in users can also select a browser-local template library and explicitly save private copies there.
- Keep browser-local drafts/templates versioned in same-origin localStorage, with validation, bounded library size and visible failure when storage is unavailable. Workspace drafts stay in memory unless the user chooses the local library. Never read private backend records anonymously.
- Keep Build, Preview and Request body in that order using shared Accord360 Tabs. Generate the full inline send example from the same unsaved render used for preview. No standalone API example remains.
- Guard frontend routes on the Node host and client navigation. Root is public. Known dashboard paths require an online-validated session before serving the SPA or rendering protected components; anonymous unknown paths redirect home, authenticated unknown paths redirect to dashboard. Legacy dashboard paths redirect only after authorization. API/auth endpoints and assets keep their own handling.
- Add an Auth360-inspired appearance popover in Accord360 UI; reuse ThemeRoot persistence/system CSS and provide separate ModeSwitcher and palette ThemeSwitcher controls, remove the legacy native selector, and retain the Emerald default. Consume the versioned package in Relay360.
- Activate the existing independent Auth360 Compose project and provision the dedicated directory/client with private ignored state. A single local startup script starts identity first, configures the relying party, then updates only Relay360 API/web authentication configuration. The web host joins the identity Docker network directly for private back-channel transport, while browser redirects use the canonical loopback public origins. PostgreSQL/SMTP/volumes are preserved.

## Risks / Trade-offs
Browser storage is device/origin-specific and removable; explain that local copies are not published templates. Existing open tabs cannot gain autosave retroactively; do not refresh the user's tab, and instruct them to copy existing inputs before their first refresh. OIDC configuration pins one canonical dashboard origin. Current sessions remain process-local and need sign-in after a host reload.

- Shared UI registry implementations live only in src/components/ui; custom adapters/compositions live in src/components. Stories mirror those folders under src/stories/components. Official CLI additions are pinned and utility imports normalized for NodeNext. Package entrypoint exports stay compatible.
