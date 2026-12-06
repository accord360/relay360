# Tasks

## 1. Customer sessions and workspace authorization
- [x] 1.1 Add durable identity, workspace, membership, invitation and key persistence with tenant/role HTTP tests and OpenAPI documentation.
- [x] 1.2 Add hosted OIDC login, opaque cookies, online validation and CSRF protection with adversarial callback/session tests and configuration documentation.

## 2. Workspace email identity
- [x] 2.1 Add branding and authoritative DNS ownership verification, live sender gates and regression tests with DNS/operator documentation.

## 3. Customer dashboard and deployment setup
- [x] 3.1 Add onboarding, workspace selection, settings, member/key/domain workflows and branded unsaved preview; consume shared Accord360 themes/tabs and verify browser workflows.
- [x] 3.2 Add independent Auth360 Compose configuration and setup instructions; verify isolated local sign-in without live delivery.

## 4. Integration verification
- [x] 4.1 Run required Rust checks, web checks, isolation integration tests and strict OpenSpec validation; record actual results and production requirements.

- [x] 4.2 Package all dashboard runtime modules, verify default and SaaS image startup in isolated containers, then restore only the failed local web service and verify health.
