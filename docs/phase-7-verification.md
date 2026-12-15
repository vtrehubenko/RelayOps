# Phase 7 — Real-time monitoring

Verified locally on 2026-12-15.

## What changes in the UI

After sign-in the app shell subscribes to the active workspace. The indicator shows
Connecting, Live, Reconnecting or Offline. An incoming event produces a six-second
notification linking to the event. Open dashboard, event, delivery and failure views
refresh in place while preserving filters and pagination. A burst can produce one
notification linking to the latest event. Use the event history to see every record.

## Protocol and access

- The browser upgrades `/api/live/:workspaceId` through Next.js. The API handles
  `/live/:workspaceId` in `apps/api/src/live/live-gateway.ts`. Use WSS over HTTPS.
  The connection is read-only. Client application messages close the connection.
- The API requires an exact `WEB_ORIGIN`, the existing session cookie, an unexpired
  session and workspace membership. It checks access again before each batch and
  on a 30-second heartbeat. Losing access closes the socket with code 4003 and
  the web app evicts that workspace's cached queries.
- `packages/shared/src/live.ts` defines ready, sync, event, delivery and configuration
  messages. Only the kind, workspace ID and optional event ID cross the socket.
  Payloads, credentials and request headers stay out of notifications.
- API writes and worker transitions publish changes via `apps/api/src/live/live-bus.ts`
  on the Redis channel `${REDIS_KEY_PREFIX}:live`. The gateway keeps the latest
  change of each kind per connection and checks pending changes every 200 ms.
  No database changes, migrations or additional environment variables are required.
- `apps/web/components/live-monitor.tsx` validates incoming frames, batches query
  invalidations and reconnects with randomized exponential delays capped at 30 seconds.
  Switching workspaces closes the old connection. On ready and periodic sync the
  client refreshes active HTTP queries to recover missed changes.

## Reproduce locally

With the existing local environment and Docker running, stop old application and
worker processes. Run the following in WSL from `/mnt/d/RelayOps`:

```sh
pnpm install --frozen-lockfile
pnpm infra:up
pnpm db:generate
pnpm db:deploy
pnpm build
pnpm test:live
pnpm dev
```

The live check requires free ports 3001 and 3197 and a web build targeting the
local API on port 3001. It uses a temporary PostgreSQL schema and Redis prefix.
For outbound delivery, follow the [worker setup](../README.md) and run
`pnpm worker` in a second terminal with delivery enabled in both processes.

Open the configured origin (normally `http://localhost:3000`), sign in and open a
workspace dashboard. Wait for **Live**, then send a test request to an active
endpoint you control. Check the notification and event count. With a configured
destination and worker, open the event to follow delivery attempts.

## Local verification and limitations

- 10 shared tests, 75 API unit tests, 36 web tests and 60 database integration
  tests passed. Coverage includes origin and session checks, workspace isolation,
  revocation, attempts, batched updates, reconnects and workspace switches.
- Build, lint, formatting and type checking passed. HTTP smoke checks passed.
- `pnpm test:live` connected a Node WebSocket client through the built Next.js
  proxy, posted a webhook, matched the event ID and read the updated dashboard.
  UI behavior was tested with React components. No manual browser walkthrough
  or hosted CI run was performed for this phase.
- Redis Pub/Sub is best effort. A missed notification may delay updates until
  the next sync or reconnect. PostgreSQL remains the source of truth. Before
  public deployment, validate proxy upgrade support, connection limits and
  database load from repeated authorization checks.

The next planned phase is analytics and reporting.
