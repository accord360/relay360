# Relay360 product design

Status: proposed baseline

## 1. Product definition

Relay360 gives developers one versioned API to send transactional email, promotional email, WhatsApp messages, and SMS, and to check what happened to each send. It owns the submission contract, message IDs, delivery history, and send policies. Connected providers submit messages to the destination networks and report delivery outcomes.

## 2. Users and developer workflow

| User | Primary job | Product surface |
| --- | --- | --- |
| Application developer | Send a message, safely retry a request, and check delivery status | HTTP API and SDK |
| Platform operator | Configure providers, run the API and worker, and resolve uncertain or failed deliveries | Deployment configuration and operational logs |
| Tenant administrator | Manage approved senders and provider connections, and control promotional sends | Sender, integration, and policy configuration |

The developer configures a sender, submits a channel-specific payload with an idempotency key, and uses the returned message ID to check delivery status. Each submission targets one recipient on one channel. Developers can call the API layer directly over HTTP or use the Rust SDK layer. Both use the same submission and tracking endpoints.

## 3. Deployment and ownership

| Mode | Operator | Delivery infrastructure |
| --- | --- | --- |
| Local development | Developer | Local PostgreSQL integration environment and a deterministic provider fixture |
| Self-hosted | Customer | Customer-operated API, worker, database, and provider credentials |
| Managed | Relay360 | Proposed hosted operation of the same API and worker with tenant-scoped integrations |

Use the same HTTP contract across deployments. Start with bring-your-own provider credentials and keep provider configuration and credentials on the server. Managed billing, provider account ownership, and commercial packaging are open decisions.

## 4. Capability scope

| Capability | Initial experience |
| --- | --- |
| Transactional email | Send from a verified sender with a subject and rendered body or template. |
| Promotional email | Send with recorded consent, include an unsubscribe mechanism, and check suppressions before dispatch. |
| WhatsApp | Send a configured template with parameters to a phone number. |
| SMS | Send a text body from a configured sender to a phone number. |
| Delivery tracking | Return a durable message ID on acceptance and update status using normalized provider outcomes. |
| Rust SDK | Ship `relay360-sdk` as the first public client, with typed message submissions, delivery status, and API errors. |

Campaign management, bulk submission, scheduled sends, automatic provider failover, and customer-facing event webhooks are follow-on capabilities.

## 5. Delivery sequence and acceptance

| Milestone | Acceptance |
| --- | --- |
| Transactional email and Rust SDK | Submit through the Rust SDK, receive a durable ID, restart the worker without losing accepted work, and retrieve a provider-confirmed outcome through the same SDK. Reusing an idempotency key with the same request creates one message. |
| Promotional email | Send through the Rust SDK and verify that an unsubscribe recorded while a message is queued prevents dispatch. |
| WhatsApp and SMS | Demonstrate one provider per channel through the same API. Verify valid callbacks, duplicate callbacks, and an uncertain submission outcome for each integration. |

The [architecture](architecture.md) defines package boundaries and recovery behavior. The public HTTP contract belongs in `packages/core/openapi/v1.yaml`, with the runnable API in `apps/api`.
