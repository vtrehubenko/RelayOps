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

If the endpoint has a signing secret, every request requires
`X-Hub-Signature-256: sha256=<64 lowercase hex characters>`, computed with HMAC-SHA256
over the exact body bytes. Verification uses a constant-time comparison before storage
or duplicate acknowledgement. This format follows [GitHub's signature contract](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries);
other provider schemes are not implemented. Missing/invalid signatures return 401.
Unavailable or unreadable encryption keys return 503 and never disable verification.
Without a configured secret, requests are unsigned and `signatureVerified` is false.
An ingestion URL is not authentication: configure a secret for untrusted/public traffic.

This signature scheme has no timestamp or freshness window. Replay protection requires
a stable idempotency key supplied by the sender. Provider-specific event-ID extraction
and timestamp-based schemes remain future work; no full provider integration is claimed.

## Persistence and idempotency

Success is HTTP 202 `{ "eventId": "uuid", "duplicate": false }` only after a committed
PostgreSQL write. It means durably received, not delivered. The transaction creates both
WebhookEvent (original bytes, hash, metadata) and one WebhookOutbox row. A database error
returns 503 without acknowledging acceptance. Retries after an ambiguous network failure
are safe when the sender supplies the same idempotency key.

Optional `Idempotency-Key` accepts 1–128 characters from letters, digits, `.`, `_`, `:`,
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
content is not redacted because signatures and future delivery require the original
bytes; it may contain sensitive data. Event readers need workspace membership. Production
needs a retention/deletion policy, access auditing, storage encryption, and storage quotas.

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
The UI renders payloads as escaped text, never HTML, and clears history/details on a
workspace switch. `/events` supports endpoint filtering, pagination and manual refresh;
`/events/:eventId` displays event details. There are no fake delivery metrics.

## Reliable future scheduling

The durable outbox closes the gap between event persistence and future queue publication.
Phase 3 deliberately has no dispatcher/worker and never marks these rows processed.
Phase 4 must claim pending rows with database locking, publish a deterministic job ID
derived from eventId, and mark processed only after publication succeeds. A crash between
publication and marking can produce duplicates; handlers must be idempotent and delivery
is at-least-once, never exactly-once. A reconciliation scan must recover pending rows.
Phase 4 must explicitly define destination snapshots and the cutover policy for this
phase's backlog before enabling delivery; stored events must not silently trigger old
external requests. SSRF controls described in [endpoints.md](endpoints.md) remain required.
