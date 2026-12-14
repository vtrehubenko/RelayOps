# Asynchronous delivery (Phase 4)

## Activation and snapshots

Delivery is opt-in: set `DELIVERY_ENABLED=true` in the API environment, restart the API,
and start the separate worker with the same database/Redis configuration. The default is
false. Existing Phase 3 outbox rows remain ineligible and are never automatically sent.
Disabling the flag stops new snapshots and prevents a newly started worker from running;
stop existing workers as well when pausing all delivery.

When enabled, ingestion snapshots every active destination's ID, name and URL in Delivery
rows, in the same PostgreSQL transaction as the event and outbox. No active targets means
no deliveries, even if targets are later added. URL edits affect subsequent events only.
A duplicate ingestion request never adds targets or reactivates old delivery. At execution
time both endpoint and destination must still be active; otherwise the attempt fails
without an HTTP request. Deactivation cannot cancel a request already in flight.

## Queue and crash recovery

A separate Nest application context runs BullMQ and an outbox dispatcher. The dispatcher
claims pending eligible outbox rows using `FOR UPDATE SKIP LOCKED` plus a 30-second lease.
Jobs use Delivery UUIDs as deterministic IDs and carry only that ID, not payloads/secrets.
The outbox is marked processed only after publication succeeds. Publication failure leaves
it recoverable; a crash between publication and marking may repeat publication safely.

PostgreSQL is the delivery state authority. Before network activity, a transaction claims
the delivery with a token/lease and creates a numbered attempt. Terminal deliveries are
never resent by duplicate jobs. Expired claims record the earlier unfinished attempt as
INTERRUPTED; a new attempt may send again. Completion updates require the matching token,
preventing an old worker from overwriting a newer attempt's state. A reconciliation scan
re-publishes nonterminal work after missing/failed Redis jobs or expired processing leases.

This is **at-least-once** delivery. The receiver can accept a request immediately before
the worker crashes; the recovered attempt can send it again. Receivers should deduplicate
using `Idempotency-Key` / `X-RelayOps-Delivery-Id`, which remain the Delivery UUID.

BullMQ stalled-job recovery and `worker.close()` complement the database leases; see
[BullMQ shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown). Shutdown stops
dispatching, waits for bounded active requests, then closes queue connections and Prisma.
Queue history is retained in this phase; a production retention policy is still required.

## Outbound transport

Only public HTTPS on port 443 is allowed. All DNS answers are validated at connection
time. The request connects directly to the chosen public IP, preserving the original Host,
TLS SNI and certificate hostname verification. Each request uses a fresh connection;
there is no proxy/environment override, redirect following, or TLS-verification bypass.
This prevents a second DNS lookup from redirecting the connection to an internal address.
See [OWASP SSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

The worker forwards the exact stored bytes with the normalized Content-Type, its own
User-Agent, event/delivery IDs and stable idempotency key. Captured inbound headers,
cookies, authorization and incoming signatures are never forwarded. Outbound signing or
destination credentials are not implemented. Response headers are limited to 16 KiB;
response bodies are not retained or drained, and the connection closes after status
headers arrive. The absolute timeout includes DNS, connection, TLS and response headers.
`DELIVERY_TIMEOUT_MS` defaults to 10000 and accepts 100–30000 milliseconds.

## State and classification

Phase 4 transitions PENDING → PROCESSING → SUCCEEDED or FAILED. Any 2xx is success.
408, 425, 429, 5xx, network/DNS failures and timeouts are classified retryable; other HTTP
statuses, TLS validation failures, blocked addresses and inactive targets are not.
Status code, duration, classification and attempt timestamps are persisted. Response
bodies and low-level errors containing destination details are not logged.

Retryable is a classification, not a scheduled retry. HTTP failures remain FAILED in
Phase 4. RETRY_SCHEDULED and DEAD_LETTERED are modeled for Phase 5, which will implement
backoff, Retry-After, retry limits, replay and advanced cancellation. Crash/publication
recovery is distinct from retrying a completed failed HTTP request.

## Read API

- `GET /workspaces/:workspaceId/events/:eventId/deliveries?cursor=<uuid>&limit=25`
- `GET /workspaces/:workspaceId/deliveries/:deliveryId`

Both require workspace membership. Lists are paginated (maximum 100), and detail returns
the latest 100 attempts with an explicit truncation flag. Event details in the UI show
snapshotted targets, states, status codes, durations and attempt classifications.
