# RelayOps

**Reliable webhooks. Complete visibility.**

RelayOps is a developer-oriented SaaS for webhook delivery, monitoring, and debugging.
The current implementation provides authentication, isolated team workspaces, and
webhook endpoint/destination configuration, durable webhook ingestion, asynchronous HTTPS
delivery, automatic retries, manual replay, event/attempt history, real-time monitoring
and workspace analytics.
See [the roadmap](docs/ROADMAP.md).

## Architecture

| Location          | Responsibility                                                       |
| ----------------- | -------------------------------------------------------------------- |
| `apps/web`        | Next.js App Router, React, Tailwind, TanStack Query, React Hook Form |
| `apps/api`        | NestJS, cookie sessions, workspace authorization, Swagger, Prisma    |
| `packages/shared` | Framework-independent contracts and Zod input schemas                |
| `docs`            | Roadmap, phase requirements, architecture and security decisions     |
| `scripts`         | HTTP smoke tests and isolated database integration tests             |

The browser uses same-origin `/api` requests through Next.js. The backend owns
identity, authorization, and data access. PostgreSQL stores users, hashed sessions,
workspaces, events, and delivery attempts. Redis provides rate limiting and BullMQ jobs
for a separately runnable delivery worker. Redis Pub/Sub carries change notifications
from the API and worker to the authenticated WebSocket gateway.

Read [architecture](docs/architecture.md), [authentication](docs/authentication.md),
[endpoint configuration](docs/endpoints.md), and [project conventions](AGENTS.md) before extending the project.

## Requirements

- Node.js 24.14.1 and pnpm 11.25.0 (`npm install --global pnpm@11.25.0`)
- Docker with Compose v2; for WSL enable Docker Desktop's Ubuntu integration
- Ports 3000/3001 for applications and 5432/6379 for infrastructure, or configured alternatives

Use one OS environment for installation and development. Do not share generated
`node_modules` between native Windows and WSL. In WSL this checkout is `/mnt/d/RelayOps`.

## Start locally

From the repository root, copy example environment files only if real files do not
already exist (PowerShell supports `Copy-Item` in place of `cp`):

```sh
pnpm install --frozen-lockfile
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Set matching local PostgreSQL and Redis passwords in root `.env` and `apps/api/.env`.
URL-encode special characters in `DATABASE_URL`. The database port there must match
root `POSTGRES_PORT`. If 5432 is occupied, use 5433 in both files. Credentials in an
existing PostgreSQL volume do not change automatically when `.env` changes.

```sh
pnpm infra:up
pnpm db:deploy
pnpm dev
```

Development startup automatically generates Prisma Client. `db:deploy` applies
committed migrations without resetting data. Never use a development reset against
a database containing valuable data.

Outbound delivery is disabled by default. To enable it, set `DELIVERY_ENABLED=true` in
`apps/api/.env`, optionally set `DELIVERY_TIMEOUT_MS=10000`, and stop any existing
`pnpm dev` process. Build and restart the applications:

```sh
cd /mnt/d/RelayOps
pnpm build
pnpm dev
```

In a second WSL terminal, run `cd /mnt/d/RelayOps` and `pnpm worker`.

Only newly received events snapshot active destinations. Existing events received while
delivery was disabled will not be sent. Both API and worker must use the same database,
Redis namespace, and enabled setting. Stop the worker with Ctrl+C; it finishes active
requests before exiting. Rebuild and restart it after worker code changes. See
[delivery operations and guarantees](docs/delivery.md).

On upgrade, stop the old worker, apply committed migrations with `pnpm db:deploy`, then
rebuild and restart both processes. Optional settings in `apps/api/.env`:

- `DELIVERY_MAX_ATTEMPTS=5` (1–20 including the first attempt, captured on ingestion or replay).
- `DELIVERY_CONCURRENCY=1` (1–32 simultaneous jobs per worker process).

- Application: <http://localhost:3000>
- Health: <http://localhost:3001/health>
- Swagger: <http://localhost:3001/docs>
- OpenAPI JSON: <http://localhost:3001/docs-json>

Register, create a workspace, open the dashboard, create or switch workspaces, and
edit settings as an owner. Sign out from the user profile dropdown. Login restores
access to existing workspaces. Workspace selection resets to the first membership
on a full page reload. No default accounts or seeded passwords are installed.

## Integrations

Open `/integrations` to issue or revoke read-only workspace keys, configure failure
alerts or connect an optional Slack incoming webhook. Create Generic, GitHub or
Stripe sources in **Endpoints**. No third-party account is required for local tests.
See [integration setup and signed examples](docs/integrations.md) for credentials,
permissions, provider signatures and notification behavior.

## Analytics

Open `/analytics` to compare daily event volume and delivery success, identify failing
endpoints, and inspect HTTP error codes and response times. Pick a recent period or
enter up to 366 inclusive UTC days. Choose an endpoint and select **Apply filters**.
Select a day on the chart with the pointer or arrow keys. **Download CSV** exports
the daily counts and success rates for the current report.
See [metric definitions, API and verification](docs/phase-8-verification.md).

## Routes and API

Frontend: `/`, `/register`, `/login`, `/onboarding`, `/dashboard`, `/settings`.
The final three routes require a live session; users without workspaces enter onboarding.
The dashboard shows workspace totals, seven UTC days of event traffic and recent deliveries.
When the connection shows **Live**, incoming events and delivery changes refresh
active views automatically. **Refresh** is available during reconnects. Open
`/workspaces` to switch or create workspaces and
`/destinations` to find outgoing targets. `/deliveries` and `/failures` provide search,
filters, sorting, pagination and expandable attempt history. The theme button remembers
the current browser's preference. See [dashboard metrics and API](docs/phase-6-verification.md).
Protected `/endpoints` and `/endpoints/:endpointId` provide endpoint and destination
management. Members can view configuration; workspace owners can create and edit it.
The interface supports copying stable ingestion URLs, replacing/removing signing secrets,
and activating/deactivating endpoints and destinations. Active ingestion URLs accept
public POST requests. `/events` and `/events/:eventId` show workspace-scoped event history
and details, including snapshotted destinations and delivery attempts.

| Method | API path                   | Access                               |
| ------ | -------------------------- | ------------------------------------ |
| POST   | `/auth/register`           | Public, rate limited                 |
| POST   | `/auth/login`              | Public, rate limited                 |
| POST   | `/auth/logout`             | Revokes current session, idempotent  |
| GET    | `/auth/me`                 | Authenticated                        |
| POST   | `/workspaces`              | Authenticated; creator becomes owner |
| GET    | `/workspaces`              | Only current user's memberships      |
| GET    | `/workspaces/:workspaceId` | Workspace member                     |
| PATCH  | `/workspaces/:workspaceId` | Workspace owner                      |

State-changing requests require `Origin` equal to `WEB_ORIGIN` and
`X-RelayOps-Client: web`, including requests made with Swagger or curl. Use the same
hostname consistently; `localhost` and `127.0.0.1` are different origins.

Endpoint API (all workspace-scoped):

| Methods    | API path                                                                     |
| ---------- | ---------------------------------------------------------------------------- |
| GET, POST  | `/workspaces/:workspaceId/endpoints`                                         |
| GET, PATCH | `/workspaces/:workspaceId/endpoints/:endpointId`                             |
| GET, POST  | `/workspaces/:workspaceId/endpoints/:endpointId/destinations`                |
| GET, PATCH | `/workspaces/:workspaceId/endpoints/:endpointId/destinations/:destinationId` |

See [endpoint design and security](docs/endpoints.md) and Swagger for request/response
contracts. Configuration is deactivated rather than deleted, preserving stable references.

Event API:

| Method | API path                                   | Access                                                    |
| ------ | ------------------------------------------ | --------------------------------------------------------- |
| POST   | `/ingest/:publicId`                        | Public; signature required when the endpoint has a secret |
| GET    | `/workspaces/:workspaceId/events`          | Workspace member; endpoint filter and cursor pagination   |
| GET    | `/workspaces/:workspaceId/events/:eventId` | Workspace member                                          |

Ingestion accepts at most 256 KiB of uncompressed JSON or raw bytes. Success (202) means
the event and its outbox record are committed, not delivered. Optional `Idempotency-Key`
deduplicates within an endpoint; conflicting reuse returns 409. Unknown/sensitive header
values are redacted; original payloads may contain sensitive data. See [ingestion details](docs/ingestion.md).

Delivery API (workspace members only):

- `GET /workspaces/:workspaceId/events/:eventId/deliveries` — cursor pagination, maximum 100.
- `GET /workspaces/:workspaceId/deliveries/:deliveryId` — status and latest 100 attempts.

In Events, filter by **Failed or dead-lettered** and open an event to inspect its deliveries.
Owners can confirm a replay of a failed delivery to the **original URL** or cancel pending
and scheduled work. Both actions use the total attempt count shown on the delivery:

- `POST /workspaces/:workspaceId/deliveries/:deliveryId/replay`
- `POST /workspaces/:workspaceId/deliveries/:deliveryId/cancel`

Send JSON `{"attemptCount": 1}` with the current count, session and trusted client headers.
See [retry and cancellation rules](docs/delivery.md#retry-policy).

For an active endpoint **without a signing secret**, copy its URL and send a local test:

```sh
INGESTION_URL='http://localhost:3001/ingest/REPLACE_WITH_PUBLIC_ID'
curl -i "$INGESTION_URL" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-001' \
  --data-binary '{"event":"demo.created"}'
```

Then open Events. Repeating the same request returns the same event ID. Signed
generic endpoints require `X-Hub-Signature-256: sha256=<HMAC-SHA256 hex over the exact body>`.
Ingestion uses the API origin directly and is the only POST route exempt from management
CSRF checks. Configure a signing secret before accepting untrusted/public traffic.

## Commands

| Command                                 | Purpose                                                                                         |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`                              | Build shared contracts, generate Prisma, watch applications                                     |
| `pnpm worker`                           | Run the built delivery worker; requires explicit activation                                     |
| `pnpm build`                            | Generate Prisma and build in dependency order                                                   |
| `pnpm lint` / `pnpm typecheck`          | ESLint / strict TypeScript                                                                      |
| `pnpm test`                             | Contract, API unit/HTTP, frontend form and flow tests                                           |
| `pnpm test:integration`                 | PostgreSQL, Redis, BullMQ, local TLS delivery, worker recovery, auth and tenant isolation       |
| `pnpm test:smoke`                       | Built apps on 3100/3101; HTTP health, OpenAPI, and protected-route redirect                     |
| `pnpm test:live`                        | Built apps on 3197/3001, isolated PostgreSQL schema and Redis prefix, WebSocket through Next.js |
| `pnpm test:e2e`                         | Headless Chromium with two accounts, workspace setup, signed events, access checks and logout   |
| `pnpm test:containers`                  | Disposable release stack with migration, recovery, health, shutdown and demo checks             |
| `pnpm format` / `pnpm format:check`     | Write / check formatting                                                                        |
| `pnpm db:generate` / `pnpm db:validate` | Generate client / validate schema                                                               |
| `pnpm db:migrate --name <name>`         | Generate development migration after a schema change                                            |
| `pnpm db:deploy`                        | Apply committed migrations                                                                      |
| `pnpm infra:up` / `pnpm infra:down`     | Start / stop infrastructure, retaining volumes                                                  |

Integration tests require local API environment settings (or injected CI variables),
create a random PostgreSQL schema and Redis namespace, and remove only those test
resources. Use a development/test database account with schema creation permission.
These tests do not reset your application tables. Delivery tests use a controlled local
HTTPS receiver with ephemeral certificates (OpenSSL required); no third-party destination
receives test or application payloads.

For browser tests, install Chromium once with `pnpm exec playwright install --only-shell chromium`.
On a Linux host missing browser libraries, the `--with-deps` option also installs
system packages and may require administrator access. Build with the default local
API URL and run `pnpm test:live` and `pnpm test:e2e` sequentially. Both start and
stop their own servers on ports 3001 and 3197. Stop the development API first.
See the [QA guide](docs/phase-11-verification.md) for the test matrix and isolation details.

After editing shared contracts, rebuild `@relayops/shared` or restart development.
After editing Prisma, regenerate the client and restart the API.

## Configuration and security

Root `.env` configures Compose. API `.env` contains `DATABASE_URL`, Redis settings,
`WEB_ORIGIN`, `PORT`, and `NODE_ENV`. Optional `REDIS_KEY_PREFIX` defaults to `relayops`.
Frontend `.env.local` uses server-only `API_URL` (default `http://127.0.0.1:3001`).
The browser always calls `/api`; the former `NEXT_PUBLIC_API_URL` setting is no longer used.
Restart/rebuild Next.js when changing the proxy destination.

`WEBHOOK_INGESTION_ORIGIN` is a server-only API setting for ingestion URLs
(default `http://localhost:3001`; HTTPS required in production). To configure signing
secrets, generate a key once and store it as `SECRETS_ENCRYPTION_KEY` in `apps/api/.env`:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep this key private and back it up separately. Existing keys must be preserved;
replacing one without re-encrypting stored secrets makes those secrets unreadable.
Restart the API and worker after changing environment settings. In development,
storing a signing secret without this key returns 503. Production requires the key at startup.
Secrets use authenticated AES-256-GCM encryption and are never returned by the API.

Destinations accept public HTTPS URLs on port 443 only. Private/reserved IPs, local
hostnames, embedded credentials, and fragments are rejected; DNS is checked on save.
Do not place credentials in URL query strings, which are visible to workspace members.
The delivery worker revalidates DNS at connection time, pins the validated public IP,
verifies the original TLS hostname, and never follows redirects. Only original body bytes
and a fixed set of safe headers are forwarded. Receivers should deduplicate using the stable
delivery ID in `Idempotency-Key`; crash recovery can resend a request (at-least-once delivery).

Sessions use random opaque tokens; only hashes are persisted. Passwords use salted
scrypt. Cookies are HttpOnly, SameSite=Lax, and Secure with a `__Host-` prefix in
production. HTTPS and an exact HTTPS `WEB_ORIGIN` are required for production.
Never commit `.env`, credentials, generated clients, or build output.

Authentication is limited to 10 attempts per minute per observed peer IP in Redis.
Ingestion allows 300 attempts/minute per observed peer IP and 120/minute per endpoint;
Redis failures reject ingestion with 503. Requests over quota receive 429 and Retry-After.
Behind the Next proxy this is a shared proxy-IP quota; trusted ingress/client IP handling
must be designed before public deployment. Redis failures fail authentication closed.
`/health` checks liveness. `/health/ready` also checks PostgreSQL schema access and Redis.

Email verification, password recovery, MFA, invitations and
production audit logging are deferred. Do not deploy publicly without addressing
these limitations. See [authentication decisions](docs/authentication.md).

## Production settings

Review the [security and upgrade guide](docs/phase-10-verification.md) before starting
the API or worker with `NODE_ENV=production`. In addition to HTTPS origins and the
encryption key, set `PAYLOAD_RETENTION_DAYS` to an integer from 1 to 365.
**Setting this value in any environment enables permanent removal of old webhook
bodies and captured headers.** It also enables cleanup of expired sessions.

Production requires signed webhooks for every provider. Registration defaults to
closed unless `ALLOW_REGISTRATION=true`. Swagger is disabled. To enable delivery,
configure `DELIVERY_ALLOWED_HOSTS` with exact comma-separated DNS names on both
processes, including `hooks.slack.com` if using Slack. New API keys expire in 90 days.

## CI and next phase

CI installs locked dependencies, starts Compose, validates/applies migrations, checks
formatting/lint/types, runs unit/component and database integration tests, builds, and
runs HTTP, WebSocket and Chromium tests. Deployment and pushing code require explicit owner permission.

For live updates, open the exact origin configured in `WEB_ORIGIN` (normally
`http://localhost:3000`). Allow WebSocket upgrades on `/api/live/:workspaceId` when
using a reverse proxy. See [live monitoring and local checks](docs/phase-7-verification.md).

See the [deployment and recovery guide](docs/deployment.md) for the production
and demo environments, migration procedure, runtime monitoring and manual release
workflow. Pushes run checks only. The next planned phase is portfolio presentation.
