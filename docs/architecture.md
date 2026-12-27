# How RelayOps delivers a webhook

A sender needs a quick acknowledgement. The receiver might be offline for minutes. RelayOps separates those two timelines at a PostgreSQL commit. The API acknowledges a durable event, and a worker owns the subsequent delivery attempts.

## Runtime boundaries

```mermaid
flowchart LR
    source[Webhook sender] -->|POST /ingest| api[NestJS API]
    browser[Browser] <-->|HTTPS and WebSocket| web[Next.js]
    web <-->|/api proxy| api
    reports[Reporting client] -->|Scoped GET /v1| api
    api <-->|Prisma| pg[(PostgreSQL)]
    api <-->|Rate limits and live hints| redis[(Redis)]
    worker[Delivery worker] <-->|Outbox, leases and attempts| pg
    worker <-->|BullMQ and Pub/Sub| redis
    worker -->|HTTPS POST| receiver[Destination]
    worker -->|Optional failure alert| slack[Slack]
```

- [Next.js](../apps/web) owns the interface. TanStack Query fetches authorized snapshots and invalidates affected queries on WebSocket hints. Reconnects and periodic refreshes recover missed updates. The gateway checks the session, exact origin and membership again before sending batches. [Live monitoring](phase-7-verification.md)
- [NestJS](../apps/api/src) owns authorization and infrastructure. The API and worker have separate entry points in one package. [Shared contracts](../packages/shared/src) contain portable TypeScript and Zod schemas. Server configuration and credentials stay outside that package.
- PostgreSQL stores the delivery schedule and outcome. Redis carries jobs containing delivery IDs, rate limits and ephemeral notifications. A Redis outage can block new ingestion through the limiter. Pending work remains recoverable from PostgreSQL.

## A retry from the inside

```mermaid
sequenceDiagram
    participant S as Sender
    participant A as API
    participant P as PostgreSQL
    participant W as Worker
    participant Q as BullMQ
    participant D as Destination
    S->>A: Signed bytes and idempotency key
    A->>A: Enforce limits and verify signature
    A->>P: Commit event, outbox and eligible delivery snapshots
    P-->>A: Event ID
    A-->>S: 202 Accepted
    W->>P: Lease eligible outbox row
    W->>Q: Publish delivery ID
    W->>P: Mark outbox processed
    Q-->>W: Claim job
    W->>P: Lease delivery and record attempt 1
    W->>D: POST bytes with delivery ID
    D-->>W: 503 Service Unavailable
    W->>P: Save attempt and next retry deadline
    W->>P: Promote due work
    W->>Q: Republish delivery ID
    Q-->>W: Claim job
    W->>P: Lease delivery and record attempt 2
    W->>D: POST bytes with same delivery ID
    D-->>W: 204 No Content
    W->>P: Finish attempt and delivery with current lease token
```

The [dispatcher](../apps/api/src/delivery/dispatcher.ts) uses short leases and `SKIP LOCKED`. A crash between publishing and marking an outbox row can publish a duplicate. The [processor](../apps/api/src/delivery/processor.ts) checks state before sending and uses a claim token when saving completion. A reconciliation loop recovers missing jobs and expired leases.

If the worker crashes after the receiver commits a charge but before the worker records success, the next attempt can repeat the charge. **Receivers must deduplicate by delivery ID** and persist that decision atomically with the business change. The sender's ingestion key and the receiver's delivery ID protect different operations. [Delivery and replay rules](delivery.md)

## Database schema

The diagram shows selected fields and all model relationships. The [Prisma schema](../apps/api/prisma/schema.prisma) defines the full composite keys and indexes.

```mermaid
erDiagram
    User ||--o{ Session : authenticates
    User ||--o{ WorkspaceMember : joins
    Workspace ||--o{ WorkspaceMember : authorizes
    Workspace ||--o{ ApiKey : issues
    Workspace ||--o| NotificationSettings : configures
    Workspace ||--o{ WebhookEndpoint : owns
    WebhookEndpoint ||--o{ Destination : targets
    WebhookEndpoint ||--o{ WebhookEvent : receives
    WebhookEvent ||--o| WebhookOutbox : schedules
    WebhookEvent ||--o{ Delivery : fans_out
    Destination ||--o{ Delivery : receives
    Delivery ||--o{ DeliveryAttempt : records
    Delivery ||--o{ SlackAlert : triggers
    WorkspaceMember {
        uuid workspaceId FK
        uuid userId FK
        enum role
    }
    WebhookEvent {
        uuid id PK
        uuid workspaceId FK
        uuid endpointId FK
        string idempotencyKeyHash
        datetime receivedAt
        datetime payloadPurgedAt
    }
    WebhookOutbox {
        uuid eventId PK,FK
        boolean deliveryEligible
        datetime processedAt
    }
    Delivery {
        uuid id PK
        uuid workspaceId FK
        uuid endpointId FK
        uuid eventId FK
        uuid destinationId FK
        enum status
        datetime nextAttemptAt
    }
    DeliveryAttempt {
        uuid id PK
        uuid workspaceId FK
        uuid deliveryId FK
        int number
        int statusCode
    }
```

The database enforces one membership per workspace and user, one event per endpoint and non-null idempotency hash, one delivery per event and destination, and one attempt per delivery and number. Composite foreign keys keep the event and destination on the same endpoint in the same workspace. [Tenant authorization](authentication.md) also applies to every workspace read.

## Design decisions and trade-offs

| Decision                                                    | Benefit                                                                        | Cost                                                                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Store raw bodies and snapshots in the ingestion transaction | Signatures and retries use the original bytes. URL edits affect future events. | More writes per request. Payloads can contain sensitive data. The body limit is 256 KiB and fan-out is capped at 50 active destinations. |
| Keep retries in PostgreSQL                                  | Deadlines and attempt budgets survive queue loss.                              | Reconciliation adds queries and a delay between the due time and execution.                                                              |
| Validate all DNS answers and pin a public IP on each send   | A second DNS lookup cannot redirect a request into a private network.          | Only public HTTPS on port 443 is supported. Redirects fail and each attempt opens a new connection.                                      |
| Publish change hints and refetch                            | Authorization stays in the API. A lost hint is recoverable.                    | More HTTP reads. Analytics refreshes less often than live activity.                                                                      |
| Compute reports in a repeatable-read transaction            | Events, outcomes and latency statistics share a consistent snapshot.           | Percentiles scan matching attempts. UTC reports are bounded to 366 days.                                                                 |

## Operating limits and next improvements

Delivery is opt-in and at least once. Replay depends on retained payloads. Outbound signing, per-destination concurrency limits and strict ordering are unavailable. A slow destination can consume worker slots. A sensible next step is to measure queue age and per-target load before introducing fairness controls.

Review [production safeguards](phase-10-verification.md) and the [deployment runbook](deployment.md) before exposing the service. Account recovery, verified email, trusted client IP handling and audit history remain open. The single-host release layout also needs a tested off-host recovery plan. See [test coverage](phase-11-verification.md) and the [local demonstration](demo.md).
