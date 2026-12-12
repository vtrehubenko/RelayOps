# RelayOps

**Reliable webhooks. Complete visibility.**

A developer-oriented SaaS foundation for webhook delivery, monitoring, debugging,
automated retries, and analytics. This repository implements the application foundation;
the business features are not implemented yet.

## Architecture

| Directory           | Responsibility                                                       |
| ------------------- | -------------------------------------------------------------------- |
| `apps/web`          | Next.js App Router, React, Tailwind CSS, TanStack Query              |
| `apps/api`          | NestJS, Swagger, Prisma, validated environment, BullMQ configuration |
| `packages/shared`   | Portable TypeScript contracts and runtime validation                 |
| `docs`              | Architecture and extension decisions                                 |
| `.github/workflows` | Continuous integration                                               |

The browser calls the API directly. Only the API accesses infrastructure. PostgreSQL
will store domain data; Redis will support BullMQ jobs. WebSocket dependencies are
installed, but no gateways, queues, workers, or fake business modules are exposed.
See [architecture](docs/architecture.md) and [project conventions](AGENTS.md).

## Prerequisites

- Node.js 24.14.1 (see `.node-version`) and pnpm 11.25.0
- Docker with Compose v2 for PostgreSQL and Redis
- Available ports: 3000, 3001, 5432, 6379

If needed, install pnpm using `npm install --global pnpm@11.25.0`.

## Run locally

From the repository root:

```sh
pnpm install --frozen-lockfile
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

PowerShell also supports `Copy-Item` in place of `cp`. Replace the example PostgreSQL
and Redis passwords in root `.env` and `apps/api/.env` with matching local values.
URL-encode special characters in the database URL password. Environment files are
ignored by Git; never reuse development passwords in production.

```sh
pnpm infra:up
pnpm db:validate
pnpm dev
```

Development startup generates Prisma Client before starting the API, including when
running `pnpm --filter @relayops/api dev` directly. After changing the Prisma schema
while the API is running, restart development or run `pnpm db:generate` manually.

- Frontend: <http://localhost:3000>
- API liveness: <http://localhost:3001/health>
- Swagger UI: <http://localhost:3001/docs>
- OpenAPI JSON: <http://localhost:3001/docs-json>

The home page shows connecting, connected, and unavailable states, polls every
15 seconds, and supports manual refresh. `NEXT_PUBLIC_API_URL` must be reachable
from the browser and is embedded at build time. Rebuild when changing it. Set
`WEB_ORIGIN` to the exact frontend origin when using a different host or port.

`/health` checks **process liveness only**, not database or Redis readiness. Prisma
connects lazily and no queue is registered, so the HTTP skeleton can start without
infrastructure. The Prisma schema intentionally has no domain models or migrations.
Create the initial migration with the first persisted feature.

## Development commands

| Command                                 | Purpose                                              |
| --------------------------------------- | ---------------------------------------------------- |
| `pnpm dev`                              | Build shared contracts; watch both applications      |
| `pnpm build`                            | Generate Prisma Client and build in dependency order |
| `pnpm lint`                             | ESLint, zero warnings allowed                        |
| `pnpm typecheck`                        | Strict TypeScript checks                             |
| `pnpm test`                             | Vitest contract/client tests and Jest API tests      |
| `pnpm format` / `pnpm format:check`     | Write / verify formatting                            |
| `pnpm db:generate` / `pnpm db:validate` | Generate client / validate Prisma schema             |
| `pnpm db:migrate --name <name>`         | Create a migration after adding models               |
| `pnpm db:deploy`                        | Apply committed migrations                           |
| `pnpm infra:up` / `pnpm infra:down`     | Start / stop infrastructure, retaining volumes       |

After editing shared contracts, run `pnpm --filter @relayops/shared build` or restart
`pnpm dev`; application watchers do not compile that package automatically.

Run `pnpm test:smoke` after building for an automated HTTP smoke test on ports 3100/3101.
It checks health, CORS, OpenAPI, and served frontend HTML, then stops its processes.
It does not execute browser JavaScript or verify PostgreSQL/Redis connectivity.

For a production-mode smoke test, run `pnpm build`, then in separate terminals run
`pnpm --filter @relayops/api start` and `pnpm --filter @relayops/web start`.

## Configuration

| File                  | Settings                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| Root `.env`           | Compose PostgreSQL credentials, database name, host ports, Redis password                      |
| `apps/api/.env`       | `NODE_ENV`, `PORT`, `WEB_ORIGIN`, `DATABASE_URL`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` |
| `apps/web/.env.local` | Public `NEXT_PUBLIC_API_URL` only                                                              |

API startup validates configuration. Changing Compose host ports requires matching API
settings. PostgreSQL initializes credentials only when creating its volume; changing
`.env` does not rotate existing database credentials. Production should inject secrets
securely instead of distributing environment files.

## Quality and next steps

CI installs locked dependencies, validates Prisma, checks formatting, lints, typechecks,
tests, and builds. It also starts Compose and smoke-tests the built HTTP applications.
Deployment is not configured. Jest preserves Nest decorator metadata; Vitest tests
portable shared code and browser HTTP handling.

Next, define tenancy, authentication, endpoint ownership, and event contracts. Then add
the initial schema and one end-to-end delivery path, with idempotency, bounded retries,
and dependency readiness tests. Hosting, TLS, observability, rate limits, and production
secret management remain future deployment work.
