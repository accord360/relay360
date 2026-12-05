# Relay360 architecture

Relay360 uses the same package boundaries as Agent360 for its messaging runtime. Reusable components live in `packages/`, and runnable entry points live in `apps/`. The public API lives in `apps/api` and serves direct HTTP callers and Relay360 SDK users. See the [product design](PRODUCT.md) for scope and release acceptance.

## Workspace layout

```text
relay360/
  apps/
    api/
    worker/
  packages/
    core/
      openapi/
        v1.yaml
    application/
    runtime/
    storage/
    providers/
    adapters/
    sdk/
      Cargo.toml
      src/
  docs/
    PRODUCT.md
    architecture.md
```

| Component | Responsibility |
| --- | --- |
| `apps/api` | Runs the public HTTP API and owns route registration, request and response mapping, and provider callback endpoints. |
| `apps/worker` | Runs background dispatch and delivery event processing. |
| `packages/core` | Owns provider-independent message types, delivery states, transition rules, and interfaces for persistence, jobs, and channel gateways. Holds the public HTTP specification at `openapi/v1.yaml`. |
| `packages/application` | Composes the messaging service. Owns use cases for submission, status reads, sender and provider selection, send policy, and delivery updates. |
| `packages/runtime` | Runs the durable delivery lifecycle using core interfaces. Owns job execution, retry scheduling, lease recovery, and reconciliation of uncertain attempts. |
| `packages/storage` | Implements PostgreSQL persistence, transactions, and the durable job queue. Provides in-memory fixtures for local tests. |
| `packages/providers` | Implements email, WhatsApp, and SMS gateways. Translates payloads and verifies and normalizes provider callbacks. |
| `packages/adapters` | Provides shared process bootstrap, configuration, secret resolution, authentication middleware, telemetry, and shutdown wiring for the two apps. |
| `packages/sdk` | Houses `relay360-sdk`, the first public client crate. It is a typed, async Rust client for the HTTP API defined by the OpenAPI contract in core. |

Application depends on core and runtime. Runtime, storage, and providers each depend on core. Adapters assemble the application and its concrete integrations at startup. Both apps consume that composition. The API host and SDKs use the OpenAPI specification as the public wire contract. Core domain types stay independent of the HTTP framework, and packages have no dependencies on `apps/`.

### Application composition

The application root receives explicit configuration for storage, enabled channels, provider gateways, sender routing, and send policy. Startup validates configured integration references and channel compatibility. Tenant-specific sender and integration records are loaded at request or job time, with the tenant scope carried into every lookup. Bootstrap resolves secret references to construct clients. The API submits or reads a message through the application, and the worker uses the same application policy when executing a queued delivery through the runtime.

## Message model

Each submission targets one recipient on one channel. Email uses `purpose: transactional` or `purpose: promotional` so Relay360 can enforce the right policy and report the right delivery outcome. Each channel has its own payload shape under a shared submission API.

| Channel | Submission data |
| --- | --- |
| Email | Verified sender, recipient address, purpose, subject, and body or template. Promotional sends use a consent record and an unsubscribe mechanism. |
| WhatsApp | Sender, recipient phone number, and a template with parameters for the first release. The adapter checks provider-specific template requirements. |
| SMS | Sender, recipient phone number, and message body. Store phone numbers in E.164 format. |

The core models a `Message` as the tenant-scoped request, a `DeliveryAttempt` as a provider submission attempt, and a `DeliveryEvent` as the normalized evidence received about an attempt. Sender configuration, consent, and suppressions are also tenant-scoped. Provider adapters receive credential references through server-side configuration.

## Public integration layers

| Layer | Location | Boundary |
| --- | --- | --- |
| SDK | `packages/sdk` (`relay360-sdk`) | Rust application code uses typed async methods. The client handles request encoding, authentication headers, and decoding API responses and errors. |
| API | `apps/api` | The HTTP server accepts both SDK and direct HTTP requests, authenticates callers, validates requests, and delegates to `packages/application`. |

SDK calls and direct HTTP calls use the same `/v1` endpoints. Both get the same authorization, idempotency, and delivery behavior because they enter through the same application use cases.

### API layer

`packages/core/openapi/v1.yaml` defines request schemas, authentication, headers, responses, and error codes. `apps/api` implements the runtime endpoints. SDK clients use the same specification, and contract checks compare API behavior with it. The OpenAPI document is an asset in core and can be used without compiling the core crate.

| Endpoint | Behavior |
| --- | --- |
| `POST /v1/messages` | Authenticates the caller, validates the channel payload, checks sender and send policy, and durably queues a message. Returns `202 Accepted` with a Relay360 message ID and `queued` status. |
| `GET /v1/messages/{messageId}` | Returns the status of a message owned by the authenticated tenant. |

The send endpoint requires an `Idempotency-Key` header. The key is scoped to the tenant and operation. Repeating the same key and normalized request returns the original acceptance response. Repeating the key with a different request returns `409 Conflict`. Publish the retention period in the API contract before release. API keys resolve the tenant on the server, and all sender and message lookups use that tenant scope.

### SDK layer

`relay360-sdk` exposes `client.messages().send(request, idempotency_key).await` and `client.messages().get(message_id).await`, with typed channel payloads, message statuses, and API errors. The client accepts a base URL and API key so consumers can use the same crate against self-hosted or managed Relay360. It sends the supplied `Idempotency-Key` on every retry of the same submission. Provider selection and delivery retries belong to the server.

The crate uses core’s OpenAPI contract and can be used independently of the server application, runtime, storage, and provider crates. HTTP contract tests cover request serialization, response decoding, and idempotency-key forwarding.

## Delivery flow

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant DB as PostgreSQL
    participant Worker
    participant Provider
    Client->>API: Submit message
    API->>DB: Store message and dispatch job together
    API-->>Client: Return message ID and queued status
    Worker->>DB: Claim job and record attempt
    Worker->>Provider: Submit delivery attempt
    Worker->>DB: Record submission outcome
    Provider->>API: Send delivery callback
    API->>DB: Store verified event and processing job together
    Worker->>DB: Apply event and update message status
```

1. The API writes the message, idempotency record, and dispatch job in one PostgreSQL transaction. Concurrent submissions with the same key are resolved by a database uniqueness constraint. The API responds after commit.
2. The worker claims the job with a lease, rechecks send policy, and persists the attempt before submitting to the configured provider. The policy recheck catches a queued promotional message whose recipient has since unsubscribed.
3. A definite transient rejection can be retried with a bounded backoff. Permanent rejections end the attempt. If a timeout or worker crash leaves provider acceptance uncertain, reconcile through a provider lookup, a callback, or a replay with the same provider idempotency key where supported. Keep the message in `delivery_unknown` when no safe reconciliation is available. Lease recovery follows the same rule for an attempt whose provider call may have started.
4. The API verifies provider callbacks against the receiving integration and durably stores each event before acknowledging it. It deduplicates by the provider integration and stable event identity. The worker correlates events to attempts within that integration, keeps unmatched events for later reconciliation, and applies state transitions that handle duplicate and out-of-order updates.

| Public status | Meaning |
| --- | --- |
| `queued` | Relay360 accepted the message and is waiting to dispatch it or retry an eligible attempt. |
| `submitted` | The provider accepted the message for delivery. |
| `delivered` | The provider reported delivery. |
| `failed` | A permanent failure occurred or eligible retries were exhausted. |
| `suppressed` | Send policy blocked a queued message before dispatch. |
| `delivery_unknown` | Relay360 cannot yet determine whether the provider accepted the attempt. |

## Deployment baseline

The proposed stack follows Agent360’s Rust workspace structure, with Axum for the API, Tokio for async execution, and PostgreSQL for state and jobs. Run the API and worker as separate processes from the same monorepo. Start with one configured provider per channel and tenant. See the [product design](PRODUCT.md) for release order.
