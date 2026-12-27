# RelayOps API

Open the [Swagger UI](http://localhost:3001/docs) or download the [OpenAPI document](http://localhost:3001/docs-json) from a running development API. Production disables both routes. Paths below are relative to the API origin. The web app adds `/api` for its same-origin proxy.

## Send an invoice twice

1. In a [development workspace](development.md#start-locally), configure the API encryption key, then create a **Generic** endpoint named **Invoice payments**. Supply a unique signing secret of 16–256 characters.
2. Keep the ingestion URL and secret in the sender's server-side environment as `INGEST_URL` and `SIGNING_SECRET`. Keep both out of source control. For forwarding, [enable the worker](delivery.md#activation-and-snapshots) and add a destination you control before sending. The [isolated demo](demo.md) includes its own receiver.
3. Run this Node.js example with a fresh invoice ID. The second call simulates a sender retry after losing an acknowledgement.

```js
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';

const { INGEST_URL, SIGNING_SECRET } = process.env;
assert.ok(INGEST_URL && SIGNING_SECRET);
const invoice = randomUUID();
const body = JSON.stringify({ event: 'invoice.paid', invoice, amount: 14900, currency: 'USD' });
const signature = createHmac('sha256', SIGNING_SECRET).update(body).digest('hex');

async function send() {
  const response = await fetch(INGEST_URL, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      'X-Hub-Signature-256': 'sha256=' + signature,
      'Idempotency-Key': invoice,
    },
    body,
  });
  assert.equal(response.status, 202);
  return response.json();
}

const first = await send();
assert.equal(first.duplicate, false);
assert.deepEqual(await send(), { eventId: first.eventId, duplicate: true });
console.log(first.eventId);
```

Search **Events** for the printed ID. Confirm the verified signature, original payload and single event. Expand its deliveries for the attempt history. For retries across process restarts persist the invoice ID and serialized bytes before the first send.

### Ingestion contract

`POST /ingest/:publicId` accepts up to 256 KiB of uncompressed data. Use the complete URL copied from the endpoint. The 48-character hexadecimal ID is separate from the management UUID. The signature covers the exact bytes sent. Production requires signatures. See [provider-specific headers and examples](integrations.md) for Stripe and GitHub.

| Response      | Meaning and sender action                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 202           | PostgreSQL committed the event or identified a duplicate. Track delivery separately with the event ID.                               |
| 400, 413, 415 | Fix invalid JSON, metadata, size or content encoding.                                                                                |
| 401, 404      | Check signature and endpoint activation.                                                                                             |
| 409           | The same key already identifies different bytes or a different normalized media type on this endpoint. Investigate before resending. |
| 429, 503      | Respect `Retry-After` when present. Retry with backoff and the same key and bytes.                                                   |

A generic `Idempotency-Key` can contain 1–128 letters, digits, dots, underscores, colons or hyphens. Omitting it creates a new event on every call. Other providers have their own duplicate rules. [Full ingestion contract](ingestion.md)

### Receiver contract

The worker posts the original bytes with a normalized content type, `X-RelayOps-Event-Id`, `X-RelayOps-Delivery-Id` and `Idempotency-Key`. The latter two contain the same delivery UUID across retries. Incoming credentials and signatures stay with the sender. Outbound requests have no RelayOps signature. Treat IDs as identifiers only.

Persist the delivery ID with the business update, then return a 2xx response. A repeated successful delivery should also return 2xx. HTTP 408, 425, 429 and 5xx are retryable. Redirects fail. [Timeouts, retry budgets and replay](delivery.md)

## Browser management

Browser writes require the configured `Origin` and `X-RelayOps-Client: web`, including registration and login. Send JSON and include cookies. Registration and login issue an HttpOnly session cookie. A missing session returns 401, an owner-only operation by a member returns 403 and an inaccessible workspace returns 404. [Session lifetime and CSRF](authentication.md)

| Path                       | Methods                | Access and input                                                                   |
| -------------------------- | ---------------------- | ---------------------------------------------------------------------------------- |
| `/auth/register`           | POST                   | Open registration only. Send `name`, `email`, `password`.                          |
| `/auth/login`              | POST                   | Send `email`, `password`.                                                          |
| `/auth/me`, `/auth/logout` | GET, POST respectively | Read the profile or end the session.                                               |
| `/workspaces`              | GET, POST              | List memberships or create a workspace with `name`. Its creator becomes the owner. |
| `/workspaces/:workspaceId` | GET, PATCH             | Read details or rename as owner.                                                   |

Prefix these routes with `/workspaces/:workspaceId`. Members can read operational data. Configuration writes, delivery actions and all key and notification routes require the owner role.

| Path                                                               | Methods                                    | Purpose                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `/endpoints`                                                       | GET, POST                                  | List or create with `name`, optional `provider` and `signingSecret`.                        |
| `/endpoints/:endpointId`                                           | GET, PATCH                                 | Read, rename, rotate signing secret or change `isActive`.                                   |
| `/destinations`                                                    | GET                                        | List workspace destinations.                                                                |
| `/endpoints/:endpointId/destinations`                              | GET, POST                                  | List or add with `name` and `url`.                                                          |
| `/endpoints/:endpointId/destinations/:destinationId`               | GET, PATCH                                 | Read or change `name`, `url` or `isActive`.                                                 |
| `/events`, `/events/:eventId`                                      | GET                                        | List metadata or inspect one event, including retained payload and redacted headers.        |
| `/deliveries`, `/events/:eventId/deliveries`                       | GET                                        | Workspace activity or deliveries for one event.                                             |
| `/deliveries/:deliveryId`                                          | GET                                        | Inspect up to 100 latest attempts, newest first. Check `attemptsTruncated`.                 |
| `/deliveries/:deliveryId/replay`, `/deliveries/:deliveryId/cancel` | POST                                       | Send the last observed `attemptCount` as a JSON field. Success returns 204. Refresh on 409. |
| `/dashboard`, `/analytics`                                         | GET                                        | Workspace overview or a UTC report with `from`, `to` and optional `endpointId`.             |
| `/api-keys`, `/api-keys/:id/revoke`                                | GET and POST on collection, POST to revoke | Issue with `name` and `scopes`. The response shows the token once.                          |
| `/notifications`                                                   | GET, PATCH                                 | Read preferences or update `inApp` and/or `slackWebhook`.                                   |

For event and delivery lists, pass `nextCursor` back as `cursor` with unchanged filters until it is null. Use `limit` to size pages. Workspace activity supports `search` and `order=asc|desc`. Filter events with `endpointId` or `failedOnly=true`, and deliveries with `filter=failed|pending|successful`. Report dates are inclusive ISO calendar dates spanning at most 366 days. [Report metrics](phase-8-verification.md)

## Reporting, monitoring and health

- Reporting clients send `Authorization: Bearer <key>` to `GET /v1/workspaces/:workspaceId/{events,deliveries,analytics}`. Select the matching `events:read`, `deliveries:read` or `analytics:read` scope. Responses omit event payloads, headers and destination URLs. [Key lifecycle](integrations.md#server-to-server-api-keys)
- The browser upgrades `/api/live/:workspaceId` with the session cookie and trusted origin. Refresh HTTP snapshots after a hint or reconnect. [Live updates](phase-7-verification.md)
- `GET /health` checks API liveness. `GET /health/ready` checks schema access and Redis and returns 503 during outages or shutdown. See [operations](deployment.md) for worker checks.
