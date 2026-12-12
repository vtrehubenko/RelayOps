# RelayOps

**Reliable webhooks. Complete visibility.**

RelayOps is a developer-oriented SaaS for webhook delivery, monitoring, and debugging.
The current implementation provides authentication, isolated team workspaces, and
webhook endpoint/destination configuration.
Webhook ingestion, delivery, retries, and analytics are future phases; no mock metrics
are shown. See [the roadmap](docs/ROADMAP.md).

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
workspaces, and memberships. Redis provides authentication rate limiting and is
configured for future BullMQ jobs. WebSocket features are deferred.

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

- Application: <http://localhost:3000>
- Health: <http://localhost:3001/health>
- Swagger: <http://localhost:3001/docs>
- OpenAPI JSON: <http://localhost:3001/docs-json>

Register, create a workspace, open the dashboard, create or switch workspaces, and
edit settings as an owner. Sign out from the user profile dropdown. Login restores
access to existing workspaces. Workspace selection resets to the first membership
on a full page reload. No default accounts or seeded passwords are installed.

## Routes and API

Frontend: `/`, `/register`, `/login`, `/onboarding`, `/dashboard`, `/settings`.
The final three routes require a live session; users without workspaces enter onboarding.
Protected `/endpoints` and `/endpoints/:endpointId` provide endpoint and destination
management. Members can view configuration; workspace owners can create and edit it.
The interface supports copying stable ingestion URLs, replacing/removing signing secrets,
and activating/deactivating endpoints and destinations. URLs are reserved only: public
event ingestion is not implemented until Phase 3, and no outbound HTTP requests are sent.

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

## Commands

| Command                                 | Purpose                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                              | Build shared contracts, generate Prisma, watch applications                 |
| `pnpm build`                            | Generate Prisma and build in dependency order                               |
| `pnpm lint` / `pnpm typecheck`          | ESLint / strict TypeScript                                                  |
| `pnpm test`                             | Contract, API unit/HTTP, frontend form and flow tests                       |
| `pnpm test:integration`                 | Real PostgreSQL/Redis authentication and tenant isolation tests             |
| `pnpm test:smoke`                       | Built apps on 3100/3101; HTTP health, OpenAPI, and protected-route redirect |
| `pnpm format` / `pnpm format:check`     | Write / check formatting                                                    |
| `pnpm db:generate` / `pnpm db:validate` | Generate client / validate schema                                           |
| `pnpm db:migrate --name <name>`         | Generate development migration after a schema change                        |
| `pnpm db:deploy`                        | Apply committed migrations                                                  |
| `pnpm infra:up` / `pnpm infra:down`     | Start / stop infrastructure, retaining volumes                              |

Integration tests require local API environment settings (or injected CI variables),
create a random PostgreSQL schema and Redis namespace, and remove only those test
resources. Use a development/test database account with schema creation permission.
These tests do not reset your application tables.

After editing shared contracts, rebuild `@relayops/shared` or restart development.
After editing Prisma, regenerate the client and restart the API.

## Configuration and security

Root `.env` configures Compose. API `.env` contains `DATABASE_URL`, Redis settings,
`WEB_ORIGIN`, `PORT`, and `NODE_ENV`. Optional `REDIS_KEY_PREFIX` defaults to `relayops`.
Frontend `.env.local` uses server-only `API_URL` (default `http://127.0.0.1:3001`).
The browser always calls `/api`; the former `NEXT_PUBLIC_API_URL` setting is no longer used.
Restart/rebuild Next.js when changing the proxy destination.

`WEBHOOK_INGESTION_ORIGIN` is a server-only API setting for reserved ingestion URLs
(default `http://localhost:3001`; HTTPS required in production). To configure signing
secrets, generate a key once and store it as `SECRETS_ENCRYPTION_KEY` in `apps/api/.env`:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep this key private and back it up separately. Existing keys must be preserved;
replacing one without re-encrypting stored secrets makes those secrets unreadable.
Restart the API after changing environment settings. The API works without this key
until a signing secret is submitted, at which point it returns 503 if unconfigured.
Secrets use authenticated AES-256-GCM encryption and are never returned by the API.

Destinations accept public HTTPS URLs on port 443 only. Private/reserved IPs, local
hostnames, embedded credentials, and fragments are rejected; DNS is checked on save.
Do not place credentials in URL query strings, which are visible to workspace members.
Delivery is not implemented. Future delivery must validate DNS again at connection time,
pin the validated IP, and prevent unsafe redirects; save-time validation alone is insufficient.

Sessions use random opaque tokens; only hashes are persisted. Passwords use salted
scrypt. Cookies are HttpOnly, SameSite=Lax, and Secure with a `__Host-` prefix in
production. HTTPS and an exact HTTPS `WEB_ORIGIN` are required for production.
Never commit `.env`, credentials, generated clients, or build output.

Authentication is limited to 10 attempts per minute per observed peer IP in Redis.
Behind the Next proxy this is a shared proxy-IP quota; trusted ingress/client IP handling
must be designed before public deployment. Redis failures fail authentication closed.
`/health` is liveness only, not dependency readiness.

Email verification, password recovery, MFA, invitations, session cleanup jobs, and
production audit logging are deferred. Do not deploy publicly without addressing
these limitations. See [authentication decisions](docs/authentication.md).

## CI and next phase

CI installs locked dependencies, starts Compose, validates/applies migrations, checks
formatting/lint/types, runs unit/component and database integration tests, builds, and
runs HTTP smoke tests. Deployment and pushing code require explicit owner permission.

Next: Phase 3, durable webhook ingestion, payload limits, signature verification,
idempotency, and event history. Delivery and outbound transport enforcement follow in Phase 4.
