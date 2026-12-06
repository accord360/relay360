# Delivery audit and verification

## Baseline audit

Before this change, the repository implemented tenant authentication, POST/GET messaging routes, channel validation, process-local atomic acceptance/idempotency and promotional email permission checks. Existing HTTP, application and core tests covered those paths. There was no Rust SDK, provider client, runnable dispatch loop, durable storage or callback endpoint. SendGrid, Gupshup and Twilio appeared in the README as examples, not existing provider choices or integrations. They are now the concrete adapters used by this change.

The public request/receipt/status schemas and endpoints remain compatible. WhatsApp purpose/category is server-side template metadata rather than a new required field. No customer signup, usage UI, live sends or paid provisioning was added.

## Fixture evidence

`apps/api/tests/delivery.rs` starts the actual API on loopback and separate fake HTTP provider endpoints. It uses the production SDK, application, PostgreSQL storage, dispatcher, policy loader and provider adapters. Credentials are injected fixture strings; recipients use reserved example addresses and fictional phone numbers. Production endpoints are not contacted.

Both **direct HTTP** and **Rust SDK** exercise all ten cases:

| Channel / purpose | Content | Verified boundary |
| --- | --- | --- |
| Transactional email | Text, HTML, dynamic template | SendGrid URL/payload, bearer auth, template variables and provider acceptance |
| Promotional email | Text, HTML, dynamic template | Same adapter, ASM group, rendered unsubscribe link, template unsubscribe configuration and permission checks |
| WhatsApp utility | Approved text template | Gupshup form payload, app/source/destination, explicit non-alphabetical parameter order and opt-in |
| WhatsApp authentication | Approved OTP template | Code repeated for both body and OTP button, opt-in |
| WhatsApp marketing | Approved marketing text template | Category-specific mapping and promotional permission in addition to opt-in |
| SMS | Text | Twilio account URL, Basic authentication, From/To/Body and SID response |

Additional tests cover original receipt replay after provider acceptance, key conflicts, tenant-isolated senders/reads, missing/invalid authentication, unapproved templates, unknown/wrong template parameters, unsubscribe requirements, suppression precedence, suppression changes while queued, missing WhatsApp opt-in, marketing consent distinct from utility consent, malformed configuration, provider 400/429/500 responses, malformed successes, missing identifiers, transport failure, PostgreSQL reopen/replay, interrupted claims, concurrent dispatcher claims and safe release when the policy file is temporarily unreadable.

All successful provider fixtures result in **submitted**, never **delivered**. IDs are persisted for investigation. These tests prove payload mapping and simulated provider acceptance, not provider credentials, account eligibility, network delivery or inbox/device receipt.

## External blockers and remaining limitations

At the initial credential audit, no `SENDGRID_API_KEY`, `GUPSHUP_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` or local `.env` was available. PostgreSQL is now provisioned only in an isolated local verification project, with disposable credentials; this does not establish any live provider setup. No approved real recipients, templates or sender identities were supplied. No live delivery was attempted, including with provider test credentials.

| Channel | Needed for an authorized live verification |
| --- | --- |
| SendGrid transactional | Existing API key with Mail Send permissions; verified sender/domain; an explicitly authorized test inbox; active dynamic template if testing that content path |
| SendGrid promotional | The above, recorded promotional consent, existing ASM group, unsubscribe-enabled template when applicable and test of actual unsubscribe behavior |
| WhatsApp utility / authentication | Existing Gupshup Business application and API key; live registered source; approved template in the correct category; exact approved parameter mapping; authorized opted-in test number; account/geography eligibility for authentication |
| WhatsApp marketing | The above with an approved marketing template, explicit marketing permission, account/recipient eligibility and applicable Gupshup/MM Lite onboarding/routing already enabled by the operator |
| Twilio SMS | Existing account SID/auth token, SMS-capable source number, destination permissions/registrations and an authorized test phone; trial verification where applicable |

Verified callback ingestion, automatic provider reconciliation and post-submission delivery updates remain unimplemented. Thus no API/SDK result can currently prove recipient delivery, nor automatically reconcile an interrupted send. The current Gupshup adapter uses the documented Business template endpoint; dedicated MM Lite v3 routing, media/flow templates and dynamic header/URL-button mapping require additional adapters. Authentication OTP buttons are supported. These are implementation boundaries, distinct from missing live credentials.

PostgreSQL and the embedded serial dispatcher are a durable single-host deployment option. A standalone worker and automatic retries remain future work. Rejected transient sends are conservatively terminal; ambiguous sends are retained unknown and never automatically resent. The database and original integration mappings must be preserved during deployments.

## Validation results

The current suite has 31 tests, including PostgreSQL-backed HTTP/SDK/provider tests, concurrent acceptance/dispatch checks and durable bootstrap/recovery tests. Database cases are explicitly marked ignored unless invoked with `--include-ignored` and `RELAY360_TEST_DATABASE_URL` pointing to a disposable PostgreSQL database. `scripts/verify_compose.py` creates the isolated test service/port and enables them. Formatting, strict clippy, locked tests and strict OpenSpec validation are recorded after the final run in the persistent-full-compose change. See [Compose verification](COMPOSE.md#verification) for the repeatable command and exact database scope.

Verified on 2026-12-05: all **31 tests passed** with PostgreSQL cases enabled and none skipped, using the isolated full Compose database. Formatting, strict locked clippy, both Compose profile configurations, strict OpenSpec validation, dependency boundary checks and diff whitespace checks passed. The final image/container smoke passed five simulated message paths, database health/volume ownership, tenant/key and policy persistence, database-only reconnection, and API plus PostgreSQL container recreation with original receipts/statuses, conflicts, suppressions and provider IDs/counts retained. Test projects and only their disposable database volumes were cleaned up. No recipient delivery is claimed.
