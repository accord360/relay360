# Shared Customer Identity for Relay360 dashboard

## Why
The dashboard already supports Auth360 hosted sign-in, but its supplied SaaS overlay is wired to local identity containers. The coordinated rollout selected https://auth.accord360cloud.com as the customer-facing login host; the actual issuer, Relay360 dashboard origin and distinct client credentials still need confirmation.

## What Changes
Add an offline registration/configuration preparer and separate production overlay with no local identity dependency. Preserve the bound code/PKCE flow, session isolation, issuer/subject workspace authority and the independent service-key email API.

## Capabilities
### New Capabilities
- `shared-dashboard-identity`: Safe preparation for shared identity using a distinct relying-party client and confirmed discovery.

## Impact
Dashboard deployment tooling, fixtures and docs only; no live registration, DNS, deployment, push, merge or mail. No production identifier or secret is guessed or activated.
