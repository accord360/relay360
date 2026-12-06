## Context
Application::send_message already resolves a tenant-owned saved template, renders subject/content, applies workspace branding, snapshots rendered text/HTML and rechecks sender policy. The SMTP adapter deliberately rejects provider template aliases but receives rendered saved-template content. The default local SMTP policy belongs to operator tenant local, so customer workspace senders still need deliberate provisioning and current domain evidence.

## Decisions
Use the existing session-authorized template list and public server-rendered preview endpoint. Browser code discovers placeholder names only; the server owns syntax, URL validation, escaping and rendering. Keep raw text/HTML and configured API aliases. Saved-template requests contain name/values and omit subject; the saved subject cannot be overridden in this schema. Saved templates always send with the current dashboard session even if a separate bearer key is connected. Queue only after a successful current preview; retry frozen payload/key unchanged. Show empty/error/loading/removed-template states and explicit browser-local guidance.

## Verification design
Extend the disposable real Auth360 browser harness with opt-in local SMTP fixtures. Use a fresh PostgreSQL container and restricted local Postfix container, private fixture env, synthetic reserved-domain evidence scoped only to the disposable workspace, and deliberate existing policy import. Verify denial before provisioning, hosted session template save/select/values/preview, durable acceptance, one mailbox delivery, original-subject replay and renderer safety. Never provision the user's workspace or contact an external mailbox.

## Risks
Preview can differ if a template is changed before acceptance; state that the saved version at acceptance is authoritative. A configured Local SMTP mode is not workspace sender provisioning. Preserve the fail-closed gate and show operator guidance rather than falling back to a different tenant.
