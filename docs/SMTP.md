# Local self-hosted SMTP

Use the repository-root `.env` for both `full` and `smtp`. The main `docker-compose.yml` loads it automatically. `.env.example` documents the settings; preserve existing `.env` values when merging updates. There is no separate SMTP environment file or Compose source.

```sh
docker compose --profile full up --build -d --wait
# Or select the focused profile, with the same root settings:
docker compose --profile smtp up --build -d --wait
```

Both profiles start exactly one API (`api`), one existing Relay360 console (`web`), PostgreSQL (`db`) and Postfix (`smtp`). API startup waits for healthy database and SMTP services. Profiles select services, while root delivery settings select behavior. Both default to Simulation; starting Postfix does not cause simulated messages to be sent to it. `dev` starts only the process-local `api-dev` service.

## Root configuration and authentication

The console connects using the `RELAY360_API_KEY` from root `.env`. It keeps that key only in tab memory. Never use a key copied from an old test stack. The API/database identity is persistent: changing a key or PostgreSQL password does not migrate an existing database. Preserve those values and use an explicit policy import or a fresh project when changing saved policy.

Root defaults serve API on `http://localhost:8080` and console on `http://localhost:3000`; `RELAY360_PORT` and `RELAY360_WEB_PORT` override them. Shell variables take precedence over `.env`, so remove stale shell overrides when checking configuration. Do not print the complete rendered Compose configuration or `.env`: they contain credentials.

## Intentionally select local SMTP

In root `.env`, replace the existing delivery assignments with these non-secret settings:

```dotenv
RELAY360_DELIVERY_MODE=live
RELAY360_BOOTSTRAP_POLICY=./config/local-smtp.json
RELAY360_CONSOLE_MODE=local_smtp
```

Keep the current API key and database password. Use a fresh project for initial local SMTP verification if another project has persisted simulation policy:

```sh
RELAY360_PORT=8086 RELAY360_WEB_PORT=3006 docker compose -p relay360-root-smtp-check --profile smtp up --build -d --wait
```

The same root settings also select Local SMTP under `--profile full`. Only the label uses `local_smtp`; the API uses real dispatch with the restricted local Postfix policy. To return to Simulation, select `simulate`, `./config/simulation.json` and the `simulate` console label, respecting the existing database policy import rules.

Connect the existing console with the root API key and confirm **Local SMTP**. Choose Email → Load local example → Queue message → Look up status. The sample uses sender `local-email` and recipient `fixture@relay360.test`; transactional text and HTML are supported. Promotional sends and provider templates receive the existing 403 policy error. No additional mailbox dashboard is provided.

Postfix delivers into `/var/mail/fixture` in a project-scoped volume. It has no host SMTP port and only an internal Docker network, rejects relaying and disables public outbound transports. No public mailbox or third-party provider is contacted by the local policy. The local sender flag does not verify ownership of any public domain.

## Verify and inspect

The verifier reads resolved root credentials through Compose without displaying them and checks the running API matches them before sending. It fails with a mismatch explanation for an old fixture-key project. It requires live dispatch and fixture addresses, then checks Submitted and exactly one matching SMTP Message-ID in the local mailbox. Its own send also checks unique body content and safe idempotent replay.

```sh
python3 scripts/verify_smtp.py --project relay360-root-smtp-check
# Verify an existing dashboard send without sending another:
python3 scripts/verify_smtp.py --project relay360-root-smtp-check --message-id msg_REPLACE_WITH_RECEIPT_ID
```

Submitted means SMTP acceptance; the mailbox check independently proves local delivery. Relay360 does not infer Delivered from a Postfix log.

```sh
docker compose -p relay360-root-smtp-check --profile smtp logs smtp
docker compose -p relay360-root-smtp-check --profile smtp exec -T smtp cat /var/mail/fixture
docker compose -p relay360-root-smtp-check --profile smtp stop
```

Optional authenticated SMTP credentials are `SMTP_AUTH_USERNAME` and `SMTP_AUTH_PASSWORD` in root `.env`; they are passed only to the API. The local MTA needs neither. Credential references and transport/sender mappings remain server-side policy fields described below; authenticated transport requires TLS.

## SMTP mappings

Configure an operator-owned SMTP server in the server-side delivery policy. No SMTP settings or credentials enter public message requests:

```json
{
  "senders": [{
    "tenant": "local",
    "id": "mail",
    "verified": true,
    "provider": {
      "type": "smtp",
      "host": "mail.your-domain.example",
      "port": 587,
      "from": "notifications@your-domain.example",
      "tls": "starttls",
      "username_env": "SMTP_AUTH_USERNAME",
      "password_env": "SMTP_AUTH_PASSWORD"
    }
  }]
}
```

`tls` defaults to required `starttls`; `implicit` supports SMTPS, typically port 465. `none` is an explicit plaintext option for the isolated local MTA. Authentication is optional, but references must be paired, resolve to nonempty values, and use TLS. Secrets remain external environment variables. Existing persistent policy seed/import rules in [DELIVERY.md](DELIVERY.md) apply; editing a bootstrap file does not replace a persisted policy. The SMTP exchange has a 30-second overall bound and 20-second per-command timeout. The deterministic SMTP Message-ID correlates with the durable attempt; it is not a provider queue identifier or a deduplication guarantee.

The adapter uses [lettre's required STARTTLS transport](https://docs.rs/lettre/latest/lettre/transport/smtp/struct.AsyncSmtpTransport.html). Local Postfix uses its [local domain delivery and transport controls](https://www.postfix.org/postconf.5.html). A final positive SMTP response produces Submitted; explicit permanent SMTP rejection produces Failed. Temporary replies, disconnects and timeouts conservatively produce DeliveryUnknown and are not automatically resent.

## Later OVH deployment

Keep the same API → Postfix service boundary, with Postfix owned and operated by Relay360 rather than an email API provider. This local configuration deliberately disables Internet delivery and is not a public-domain deployment recipe. OVH deployment needs a production Postfix policy, owned domain and DNS/reverse DNS, sender authentication/signing, TLS, an appropriate relay access policy, outbound connectivity and delivery operations. Those are future work; no OVH deployment or public DNS change is made by the local startup command.



## Verification and cleanup — 2026-12-05

- The main-file smtp/full profiles resolved to exactly api, db, smtp and web. A focused local SMTP test through regular Chrome reached Submitted; Postfix logged delivered to mailbox, and exactly one message with the unique body was verified. A separate full Simulation test produced three simulated channel submissions and no Postfix mail.
- The official crates.io IPv4 sparse-index path recovered after intermittent zero-byte stalls. A genuinely uncached API release build then succeeded with unchanged Dockerfile/dependencies. The fresh image ran healthy under full; its simulated Email submission/status lookup passed. The classic builder worked without Buildx.
- Root environment migration preserved existing assignments, including the API key, merged missing safe local defaults and removed the SMTP-specific environment source. Root resolution/precedence and safe Simulation mode were checked without exposing credentials. Smoke scripts now inherit root API/database credentials instead of separate fixture keys.
- The user then requested container cleanup. All 16 chat-created containers in relay360-smtp, relay360-smtp-main-check, relay360-smtp-sim-check and relay360-build-check were removed by exact verified project labels. No volume, database, message, image or unrelated container was deleted. No new test stack or root-configured SMTP send was started after that instruction. When the user restarted their own main stack, read-only API and dashboard-proxy lookups confirmed the root key authenticates and an invalid key is rejected.
- Port 3003 belonged to the earlier fixture-key project, so it rejected the root key. That old instance has now been removed, along with the instances on 3002, 3004 and 3005. The user subsequently restarted their own main stack on port 3000; its root key was verified through authenticated read-only API/proxy lookups, and its console reports Simulation. That user-started stack and unrelated services were left untouched. Future restarts use the root `.env` key.
