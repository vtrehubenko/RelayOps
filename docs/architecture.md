# Architecture

## Boundaries

RelayOps uses two applications in a pnpm workspace. Next.js serves the interface;
NestJS owns HTTP and infrastructure access. This keeps domain logic out of React
without introducing microservices or a monorepo orchestrator.

```text
Browser -> Next.js (3000)
Browser -> Next.js /api proxy -> NestJS (3001) -> Prisma -> PostgreSQL
Ingestion -> PostgreSQL (event + destination snapshots + outbox)
Separate worker -> Outbox dispatcher -> BullMQ / Redis -> Delivery processor
Delivery processor -> Validated public HTTPS destination
Delivery processor -> PostgreSQL (attempts + state)
Both applications -> @relayops/shared (contracts)
```

Shared contracts compile to JavaScript and declarations before dependent applications.
The package has no framework dependency. A runtime guard checks health JSON instead of
relying on a type assertion across the network boundary.

## Frontend

App Router layouts are server components. A small client provider owns one QueryClient
per mounted application. TanStack Query handles session/workspace state, health polling,
cancellation, retry, and error states. React Hook Form and shared Zod schemas validate
authentication and workspace forms. HTTP requests time out after five seconds. Tailwind
provides styling without external font downloads or a component library.

The API destination is the server-only API_URL setting; browsers use the same-origin /api proxy.
The status card reports API liveness, not overall infrastructure readiness.

## Backend

Nest modules separate health, authentication, workspaces, configuration, and database access. Configuration is
validated at startup. CORS allows the configured web origin; it is not authentication.
Swagger documents health, authentication, and workspace endpoints. DatabaseModule owns PrismaService, which connects
lazily and disconnects on shutdown. User, Session, Workspace, and WorkspaceMember are
persisted with the initial migration. The second migration adds WebhookEndpoint and
Destination with a composite workspace/endpoint foreign key. See [authentication.md](authentication.md) for
cookie/CSRF policy, password hashing, session expiry, and reusable tenant guards.

The EndpointsModule reuses those guards for owner-only configuration writes and member
reads. A signing-secret cipher binds encrypted values to their owning endpoint. A
destination policy rejects non-public URLs and DNS answers without sending HTTP requests.
See [endpoint design](endpoints.md) for URL stability, encryption-key operations, and
the connection-time restrictions enforced by the delivery worker.

The delivery worker runs as a separate Nest application context from the same API package.
Its outbox dispatcher and reconciliation loop publish ID-only BullMQ jobs. PostgreSQL
claims and completion tokens protect state against duplicate jobs and stale workers;
at-least-once recovery may resend an interrupted request. PostgreSQL owns retry deadlines,
attempt budgets and dead letters. BullMQ carries runnable delivery IDs, with one job
attempt per publication. See [delivery design](delivery.md).

## Live monitoring

The API and worker publish workspace change notifications via Redis Pub/Sub after
writes commit. Nest handles native WebSocket upgrades on `/live/:workspaceId` using
`ws`. Next.js forwards the browser's same-origin `/api/live/:workspaceId` connection.
The gateway checks the origin, session and workspace membership on connection and
revalidates access before each batch. TanStack Query fetches authorized HTTP snapshots
on changes, reconnects and periodic syncs. See [Phase 7](phase-7-verification.md).

## Workspace analytics

The API computes [report metrics](phase-8-verification.md) in a repeatable-read
PostgreSQL transaction. Indexed ranges bound event and completion dates. Grouping
sets combine daily and endpoint totals in one delivery scan. One set of filtered
HTTP responses supplies percentiles and the ten most frequent error codes.
The browser caches reports by workspace and filters. Periodic sync and reconnects
refresh active reports without running percentile queries on every delivery.

## Infrastructure and toolchain

Compose provides PostgreSQL 17 and Redis 7.4 with named volumes, restart policies,
local-only port bindings, passwords, and health checks. Applications run on the host.
This is local infrastructure, not a production deployment template.

Node 24 and pnpm 11 are pinned. Next.js 16 / React 19, NestJS 11, Prisma 6, and TypeScript
5.9 form the initial compatible toolchain. Prisma 6 retains the conventional small client
integration; review adapters and migration behavior before upgrading its major version.
The lockfile fixes the dependency graph; dependency upgrades should run through CI.

## Verification and future work

Vitest checks portable contracts, the browser HTTP client, and authentication/workspace
forms and flows. Jest with ts-jest preserves decorator metadata for Nest HTTP tests and
checks configuration validation. Integration tests use real PostgreSQL and Redis in
isolated test schemas/namespaces to verify sessions, permissions, and tenant isolation.
CI applies migrations, builds both applications, and performs HTTP smoke tests,
including protected-page redirects. CI does not deploy or push code.

Phase 1 establishes authentication and tenancy; Phase 2 adds workspace-scoped endpoint
and destination configuration. Phase 3 stores original webhook bytes and redacted metadata,
enforces signatures/idempotency/limits, and exposes workspace-scoped event history. The
event, destination snapshots (when enabled), and outbox row are written atomically.
Phase 4 adds the separate dispatcher/worker, bounded HTTPS transport, and workspace-scoped
delivery/attempt history. See [ingestion architecture](ingestion.md). Global automatic body parsing is
disabled in favor of bounded raw ingestion parsing and JSON management parsing; only
canonical ingestion POST routes bypass CSRF. Authentication and ingestion share the
atomic Redis limiter implementation while using separate quotas and key namespaces.
See [Phase 1 verification results](phase-1-verification.md). Liveness
remains separate from dependency readiness; add a readiness endpoint before deployment.
Production also needs trusted ingress configuration, account recovery and verification,
structured audit logs, metrics, and deployment-specific shutdown behavior. Future
resource queries must enforce the workspace scope described in the authentication design.
