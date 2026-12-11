# Architecture

## Boundaries

RelayOps uses two applications in a pnpm workspace. Next.js serves the interface;
NestJS owns HTTP and infrastructure access. This keeps domain logic out of React
without introducing microservices or a monorepo orchestrator.

```text
Browser -> Next.js (3000)
Browser -> NestJS (3001) -> Prisma -> PostgreSQL (future domain queries)
                       -> BullMQ -> Redis (future jobs)
Both applications -> @relayops/shared (contracts)
```

Shared contracts compile to JavaScript and declarations before dependent applications.
The package has no framework dependency. A runtime guard checks health JSON instead of
relying on a type assertion across the network boundary.

## Frontend

App Router layouts are server components. A small client provider owns one QueryClient
per mounted application. TanStack Query handles health polling, cancellation, retry,
error states, and manual refresh. HTTP requests time out after five seconds. Tailwind
provides styling without external font downloads or a component library.

The public API URL is a build-time browser setting and must never contain a secret.
The status card reports API liveness, not overall infrastructure readiness.

## Backend

Nest modules separate health, configuration, and database access. Configuration is
validated at startup. CORS allows the configured web origin; it is not authentication.
Swagger documents the health contract. DatabaseModule owns PrismaService, which connects
lazily and disconnects on shutdown. No speculative user or event model is introduced.

BullMQ has shared connection settings but no queues or workers. Nest's Socket.IO adapter
and WebSocket packages are available, but no placeholder gateway or event is exposed.
These are extension points, not functioning delivery or real-time product features.

## Infrastructure and toolchain

Compose provides PostgreSQL 17 and Redis 7.4 with named volumes, restart policies,
local-only port bindings, passwords, and health checks. Applications run on the host.
This is local infrastructure, not a production deployment template.

Node 24 and pnpm 11 are pinned. Next.js 16 / React 19, NestJS 11, Prisma 6, and TypeScript
5.9 form the initial compatible toolchain. Prisma 6 retains the conventional small client
integration; review adapters and migration behavior before upgrading its major version.
The lockfile fixes the dependency graph; dependency upgrades should run through CI.

## Verification and future work

Vitest checks portable contracts and the browser HTTP client. Jest with ts-jest preserves
decorator metadata for Nest HTTP tests and checks configuration validation. HTTP tests
verify health JSON, CORS, and OpenAPI. CI additionally builds both applications, starts
Compose, and performs HTTP smoke tests. CI does not deploy or push code.

Liveness is separate from readiness: add dependency readiness checks once business
endpoints require the database and queues. Define tenancy and authentication before
ingestion; introduce migrations with the first domain model. Production needs access
control, HTTPS, secure configuration injection, validation for future request bodies,
structured logs, metrics, and deployment-specific shutdown behavior.
