## Context
SMTP and SendGrid share the same tenant policy checks. Some installations are private.
## Goals / Non-Goals
Stop all future email for the tenant and address. Leave other tenants, channels and accepted receipts intact.
## Decisions
Issue a random opaque token per case-insensitive mailbox and tenant. GET shows a form because scanners fetch links. POST records a durable timestamp. Check it at acceptance and dispatch, independent of link configuration. Only generate links with a trusted public origin. Dynamic provider templates require an operator-supplied placeholder.
## Risks / Trade-offs
Forwarding grants the recipient the ability to unsubscribe. Account recovery mail is also blocked. Dispatch already underway cannot be recalled. Keep the route available for old links.
