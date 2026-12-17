# Webhook ingestion (Phase 3)

`POST /ingest/:publicId` receives external requests without a user session. Only this
exact POST route bypasses management CSRF checks. An active endpoint is required; unknown
and inactive IDs return 404. Use the API ingestion origin directly, not the Next.js proxy.
Browser CORS remains restricted; webhook senders are server-to-server clients.

## Payload and signature contract

The body limit is 256 KiB (262144 bytes), enforced while reading. Compressed bodies are
rejected with 415 to preserve unambiguous original bytes and avoid decompression bombs.
JSON media types (`application/json` or `+json`) must contain valid UTF-8 JSON, including
valid scalar JSON. Invalid JSON returns 400. Other media types preserve arbitrary bytes;
UTF-8 data is displayed as text, binary data as base64. Missing Content-Type defaults to
`application/octet-stream`. No remote URL in a body or header is fetched.

For signed generic endpoints and GitHub, every request requires
`X-Hub-Signature-256: sha256=<64 lowercase hex characters>`, computed with HMAC-SHA256
over the exact body bytes. Verification uses a constant-time comparison before storage
or duplicate acknowledgement. This format follows [GitHub's signature contract](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries).
Stripe endpoints require a timestamped `Stripe-Signature` instead. Missing or invalid signatures return 401.
Unavailable or unreadable encryption keys return 503 and never disable verification.
Production rejects unsigned requests with 401, including on legacy generic endpoints.
Generic endpoints in development and tests may accept unsigned requests with
`signatureVerified` set to false. Keep these endpoints private.

Generic and GitHub signatures have no timestamp or freshness window. GitHub uses
`X-GitHub-Delivery` for retries. Stripe verifies a five-minute window and takes
the event ID from the signed body. See [provider examples](integrations.md).

## Persistence and idempotency

Success is HTTP 202 `{ "eventId": "uuid", "duplicate": false }` only after a committed
PostgreSQL write. It means durably received, not delivered. The transaction creates
WebhookEvent (original bytes, hash, metadata), one WebhookOutbox row, and active destination
snapshots as Delivery rows when delivery is enabled. A database error
returns 503 without acknowledging acceptance. Retries after an ambiguous network failure
are safe when the sender supplies the same idempotency key.

For generic sources, optional `Idempotency-Key` accepts 1–128 characters from letters, digits, `.`, `_`, `:`,
and `-`. Only its SHA-256 hash is stored. A unique constraint scopes it to one endpoint.
The same key with the same bytes and normalized media type returns 202 with the original
event ID and `duplicate: true`; no second event/outbox row is created. Different bytes or
media type with the same key returns 409. Concurrent duplicates use the same database
constraint. Requests without keys are distinct even if their bodies match. Keys are not
expired in this phase and remain deduplicated while the corresponding event is retained.

## Metadata, limits, and ownership

Header capture uses a conservative allowlist of content metadata and event/request IDs.
All other values (including authorization, cookies, signatures, custom credentials, and
the idempotency key) are stored as `[REDACTED]`. Capture is bounded to 48 header names and
512 characters per permitted value. Query strings and client IPs are not stored. Body
content is not redacted because signatures and delivery require the original
bytes. It may contain sensitive data. Header capture drops Content-Type parameters
and masks recognized credential patterns even in permitted headers. Event readers
need workspace membership. See the [retention policy](phase-10-verification.md).

Redis rate limits each observed peer IP to 300 ingestion attempts/minute and each known
endpoint to 120/minute, using atomic counters and expiry. Limits return 429 with
`Retry-After: 60`. Redis errors fail closed with 503. Forwarded-IP headers are untrusted.
Body-size limits apply before the guard; a trusted ingress must additionally constrain
connections, upload duration, and traffic before parsing. Behind a proxy the IP quota is
shared until a trusted client-IP policy is configured.

## History API and UI

- `GET /workspaces/:workspaceId/events?endpointId=<uuid>&cursor=<uuid>&limit=25`
- `GET /workspaces/:workspaceId/events/:eventId`

Both require a session and workspace membership. History uses stable `(receivedAt, id)`
descending pagination, capped at 100 rows; list responses omit bodies and captured headers.
Cursor and endpoint filters are checked within the authorized workspace. Detail returns
the exact bytes in base64 and UTF-8 text where valid, redacted headers, and body hash.
After cleanup, `payloadPurgedAt` holds the removal time, both body fields are
null, and headers are empty. The hash and idempotency record remain available.
The UI renders payloads as escaped text, never HTML, and clears history/details on a
workspace switch. `/events` supports endpoint filtering, pagination, live updates and manual refresh;
`/events/:eventId` displays event details. There are no fake delivery metrics.

## Reliable scheduling

Phase 4 implements the durable outbox dispatcher and separate BullMQ worker. Each job ID
is the Delivery UUID for one snapshotted destination. Publication precedes the processed
marker, and reconciliation recovers nonterminal database work. Delivery is at-least-once;
receivers must deduplicate stable delivery IDs after ambiguous failures.

Delivery requires explicit activation. Phase 3 backlog and events received while delivery
was disabled remain ineligible, with no destination snapshots. Enabling delivery later
does not send them or change duplicate ingestion results. See [delivery.md](delivery.md)
for cutover, transport restrictions, shutdown and failure classification.
