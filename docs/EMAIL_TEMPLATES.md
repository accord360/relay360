# Reusable transactional email

Relay360 owns saved templates per authenticated tenant. Open **Email templates** in the dashboard, select a customer workspace or connect a caller key, load an existing template or enter a new name, subject and text/HTML body. Example values are a JSON object of strings. The **Build** tab contains the editable draft and **Save template**. Entering **Preview** automatically renders current unsaved inputs without an API key or sending. Example values live in Preview and update the rendering automatically; **Refresh preview** retries a failed request. Tab switches preserve edits and example values, and opening a new or saved template starts in Build. Preview displays loading and validation/request errors and discards results from older drafts. An unnamed draft uses a preview-only name; saving still requires a valid name and authorized workspace session or connected key. Loaded templates can be edited and previewed without saving those edits. **Save template** creates or replaces the name; concurrent edits are last writer wins.

Caller keys authorize management and sends for their tenant. In optional customer mode, workspace owners, admins and editors can save templates and send; viewers can read and preview. Backend membership checks enforce those roles. Memory mode loses templates on restart; PostgreSQL mode persists them. No new settings or paid email service are required. Existing raw sends and `type: template` operator-configured provider templates retain their behavior.

## HTTP usage

Use `Authorization: Bearer <caller-key>` and `Content-Type: application/json`. `GET /v1/email-templates` lists your tenant's full templates, sorted by name. `POST /v1/email-templates` saves this object and returns 204:

```json
{"name":"account-confirmation","subject":"Confirm your account, {{name}}","format":"html","body":"<p>Hello {{name}}</p><a href=\"{{url:confirmation_link}}\">Confirm account</a>"}
```

`POST /v1/email-templates/preview` accepts `{"template": <draft object>, "values": <string map>}` and returns `{"subject": "...", "content": {"type":"html", "body":"..."}}`. This operation requires no API key and renders only supplied inputs; it never reads saved templates, enqueues or sends. Listing and saving templates and all message operations require a valid tenant key or an authorized customer dashboard session. Preview optionally accepts a supplied `branding` object (`logo_url`, `primary_color`, `footer`, `default_sender`); it validates and applies that object without reading tenant storage.

Send with `POST /v1/messages` and the existing required `Idempotency-Key`:

```json
{
  "channel":"email",
  "sender_id":"local-email",
  "to":"fixture@relay360.test",
  "purpose":"transactional",
  "content":{
    "type":"saved_template",
    "name":"account-confirmation",
    "values":{"name":"Alex","confirmation_link":"https://app.example.test/confirm?token=example"}
  }
}
```

Omit `subject` or supply an empty string; the saved subject supplies it. Promotional purpose is rejected for saved templates. Missing templates return 404; invalid syntax, values or rendering return 400; storage failures return 503. No partial message is accepted on failure. A successful send renders immediately and stores that content with the acceptance. Editing a template affects future new sends only. Retry the exact original request and key to retrieve its original receipt even after edits. Changing values with the same key returns 409. Dispatch applies the existing sender policy and SMTP uncertainty rules.

## Interpolation and limits

`{{name}}` substitutes a string in subjects, text bodies and HTML text. Keys contain 1–64 ASCII letters, digits or underscores. Values must match exactly the unique keys used across subject and body: missing and extra keys are errors. HTML values are escaped. There are no expressions, loops, raw HTML values or nested objects.

In HTML, `{{url:confirmation_link}}` is supported only as the entire double-quoted `href` attribute value, preceded by a space: `<a href="{{url:confirmation_link}}">Confirm</a>`. Values must start with `https://` or `http://` and contain no whitespace or controls; output is attribute-escaped. Other attribute substitutions are rejected. HTML is a fragment using common email tags: a, p, div, span, strong, em, b, i, u, br, hr, table, thead, tbody, tfoot, tr, td, th, h1–h6, ul, ol, li, img, blockquote, pre, code, small and center. Attributes may be static, with quoted values or Boolean attributes. Script/style/raw-text elements, comments, SVG and full document declarations are rejected. Use inline static styles. Escape literal angle brackets in text. Static HTML is trusted caller-authored markup, not sanitized arbitrary user HTML. Dashboard previews are sandboxed and prohibit network requests.

Names use the existing Relay360 reference format (1–128 characters). Subject source and rendered subject are limited to 998 UTF-8 bytes and cannot contain CR/LF. Body source and rendered body are limited to 262,144 bytes. At most 64 values are allowed, each at most 65,536 bytes. NUL is rejected. The API body limit is 2 MiB. Empty rendered bodies are rejected during preview and send rendering. Use the preview endpoint to validate before saving or integrating.

The Rust SDK's shared `EmailContent::SavedTemplate { name, values }` works with `messages().send`; use an empty `subject` in `SendRequest::Email`.

## Isolated verification

The following uses disposable fixtures, separate from the saved Compose stack. Postfix rejects nonlocal recipients and disables outbound and relay transports. It sends only to `fixture@relay360.test`. Run from the repository root, with Docker available:

```sh
docker compose -p relay360-template-fixture -f apps/api/tests/fixtures/email-template-compose.yml up --build -d --wait
```

Read the ephemeral database and SMTP ports with `docker compose -p relay360-template-fixture -f apps/api/tests/fixtures/email-template-compose.yml port db 5432` (and `port smtp 25`). Set `RELAY360_TEST_DATABASE_URL=postgresql://fixture:fixture-only@127.0.0.1:<db-port>/fixture?sslmode=disable` in your shell, then run:

```sh
cargo test -p relay360-api --test delivery --test persistence --locked -- --ignored
python3 scripts/verify_email_templates.py --smtp-port <smtp-port> --postfix-container relay360-template-fixture-smtp-1
docker compose -p relay360-template-fixture -f apps/api/tests/fixtures/email-template-compose.yml down --volumes
```

The smoke test verifies draft preview, saved template persistence across an API restart, original render snapshots after edits, receipt replay, SMTP submission and exactly one matching Postfix mailbox message. PostgreSQL tests additionally cover concurrent replays and tenant isolation. The script requires a disposable localhost database and checks the local Postfix outbound restrictions before sending.

## Workspace branding

Customer workspace settings store reusable branding. HTML saved-template sends include the workspace logo, color and footer; text saved-template sends include the footer. Dashboard preview uses the same renderer with the current unsaved draft and selected workspace branding. Accepted messages snapshot their branding, so subsequent settings changes do not alter queued email or idempotent replays. Raw API email content is unchanged. The operator sender must match the workspace default sender and a currently verified domain for live sends. See [workspace setup](SAAS.md).
