# Integrations and failure alerts

Open **Integrations** at `/integrations`. Workspace owners manage keys and notification
preferences. Members can read the connection guide. External services are optional.

## Server-to-server API keys

Choose a descriptive name, select only the scopes the client needs, and create the key.
Copy the token into a server-side secret store before hiding it. Only a SHA-256 digest
of the 32 random bytes encoded as a prefixed token is stored. The API checks the digest,
workspace, expiration, revocation status and required scope on every read. New keys
expire 90 days after creation. Legacy keys with `expiresAt: null` remain valid until
revoked. To rotate one, issue a replacement, switch the client, then revoke the old key.
Revocation takes effect on subsequent requests.

Send `Authorization: Bearer <key>` directly to the API over HTTPS outside local development.
The base path is `/v1/workspaces/:workspaceId`. Each route accepts GET requests only.

| Scope             | Route                                      | Data                                                                                |
| ----------------- | ------------------------------------------ | ----------------------------------------------------------------------------------- |
| `events:read`     | `/events`                                  | Event metadata and pagination, excluding bodies and headers                         |
| `deliveries:read` | `/deliveries`                              | Delivery status, timestamps, attempt count and destination identity, excluding URLs |
| `analytics:read`  | `/analytics?from=2026-12-01&to=2026-12-15` | [UTC analytics](phase-8-verification.md) with an optional endpoint filter           |

The event and delivery lists accept the same filters and cursor pagination as the
[interactive API](phase-6-verification.md). A missing or revoked key or mismatched
workspace returns 401. Missing permissions return 403. Limits are 300 requests per
minute per observed peer IP and 120 per key. A 429 response includes Retry-After.

For example, set `WORKSPACE_ID` and inject `RELAYOPS_API_KEY` into the environment of
a local Node.js client with the events scope. This example prints only the page size.

```js
const url = new URL(
  '/v1/workspaces/' + process.env.WORKSPACE_ID + '/events?limit=5',
  'http://localhost:3001',
);
const response = await fetch(url, {
  headers: { Authorization: 'Bearer ' + process.env.RELAYOPS_API_KEY },
  redirect: 'error',
});
if (!response.ok) throw new Error('Request failed with status ' + response.status);
console.log((await response.json()).items.length);
```

Owner management uses the existing cookie session, workspace guard and trusted-origin
write checks under `/workspaces/:workspaceId`. GET and POST `/api-keys` list metadata
and issue a key respectively. POST `/api-keys/:id/revoke` returns 204. GET and PATCH
`/notifications` read and change preferences. Only the creation response contains
the new token. Bearer keys cannot manage settings, start a session, access the live
socket or read event details.

## Receiving webhooks

Create an endpoint in **Endpoints** and choose its provider. Each endpoint has a
fixed provider and ingestion URL. Configure `SECRETS_ENCRYPTION_KEY` in the API to
store signing secrets. Use separate endpoints for different senders. A public
provider needs a reachable HTTPS ingestion URL. For development, expose only the
specific ingestion route through infrastructure you control. The local examples
below require no public access. Keep credentials, webhook URLs and raw requests out
of logs. The [ingestion limits](ingestion.md) apply to all three providers.

### Generic

The default provider preserves existing endpoints. Send a POST to the copied URL.
Use a signing secret and a stable `Idempotency-Key` for retries. Signed generic
requests use the GitHub-compatible SHA-256 signature. Unsigned generic endpoints
are suitable for isolated local tests.

### GitHub

Create a GitHub endpoint with a random signing secret. In the repository's webhook
settings, enter the copied ingestion URL, select JSON, use the same secret and
choose the events to receive. Inspect a test delivery in **Events**. RelayOps
verifies the [GitHub signature](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries)
over the original bytes and uses `X-GitHub-Delivery` to deduplicate redeliveries.
The delivery ID is outside the signed body. Treat it as a retry identifier only.

### Stripe

Create a Stripe endpoint with a random temporary secret if you need the URL first.
Register the ingestion URL as a Stripe webhook destination in test mode. Replace
the temporary secret in RelayOps with that destination's signing secret before
sending an event. Use a separate endpoint for live mode. RelayOps checks the
[Stripe signature](https://docs.stripe.com/webhooks) over the timestamp, a dot and
the original bytes. It accepts a matching v1 signature within five minutes of the
server clock in either direction. Keep system clocks synchronized. Only JSON
events with an `evt_` ID are supported. That ID identifies retries. Identical event
IDs with changed body bytes or media type return 409.

### Local signed examples

Set `INGEST_URL` to the URL of a local test endpoint, `PROVIDER` to the selected
provider and `SIGNING_SECRET` to its signing secret. Run the following in a Node.js
ES module with outbound delivery disabled or only controlled test destinations.
Repeat with the same provider, endpoint and body to verify deduplication.

```js
import { createHmac } from 'node:crypto';

const { PROVIDER, SIGNING_SECRET, INGEST_URL } = process.env;
const stripe = PROVIDER === 'STRIPE';
const body = JSON.stringify({ id: 'evt_local001', type: 'example.received' });
const t = Math.floor(Date.now() / 1000);
const digest = createHmac('sha256', SIGNING_SECRET)
  .update(stripe ? t + '.' + body : body)
  .digest('hex');
const headers = { 'Content-Type': 'application/json' };
if (stripe) headers['Stripe-Signature'] = 't=' + t + ',v1=' + digest;
else headers['X-Hub-Signature-256'] = 'sha256=' + digest;
if (PROVIDER === 'GITHUB') headers['X-GitHub-Delivery'] = 'local-delivery-001';
if (PROVIDER === 'GENERIC') headers['Idempotency-Key'] = 'local-event-001';
const result = await fetch(INGEST_URL, { method: 'POST', headers, body, redirect: 'error' });
if (result.status !== 202) throw new Error('Ingestion failed with status ' + result.status);
console.log((await result.json()).duplicate);
```

## Failure notifications

Alerts apply to the whole workspace. In-app alerts are enabled by default and link
to the affected event. A failure is terminal when a delivery becomes FAILED or
DEAD_LETTERED. Temporary failures awaiting retries and cancellations do not alert.
A manual replay can produce another terminal failure. Live alerts are best effort
and may be combined during bursts. Use **Failed deliveries** for current failures.

For optional Slack alerts, enable outbound delivery and run the [worker](../README.md).
Include `hooks.slack.com` in the production `DELIVERY_ALLOWED_HOSTS` list.
Create an [incoming webhook for a Slack channel](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/).
Enter its secret URL in **Integrations** and choose **Connect Slack**. Only standard
HTTPS URLs on `hooks.slack.com/services/…` are accepted. Saving validates the format
without sending a message. The URL is encrypted using AES-256-GCM bound to the workspace.
The API returns only `slackConfigured` and `inApp`. PATCH accepts `inApp` and/or
`slackWebhook`. Omit the URL to preserve it or send null to disconnect.

Slack messages include workspace, event and delivery IDs and the attempt number.
The worker records the alert in the same transaction as the terminal failure.
A separate dispatcher claims pending alerts and rechecks the configuration version
before posting. Replacing or disconnecting the webhook invalidates pending alerts
for its prior version. Already in-flight requests can still complete. Slack failures
do not trigger more webhook deliveries. Temporary errors allow up to three send
attempts with delays of at least 15 and 30 seconds. Retry-After values over one day
end retries. Ambiguous network failures can produce duplicates.
