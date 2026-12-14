# Architecture

## Boundaries

RelayOps uses two applications in a pnpm workspace. Next.js serves the interface;
NestJS owns HTTP and infrastructure access. This keeps domain logic out of React
without introducing microservices or a monorepo orchestrator.

```text
Browser -> Next.js (3000)
Browser -> Next.js /api proxy -> NestJS (3001) -> Prisma -> PostgreSQL
                       -> BullMQ -> Redis (future jobs)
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
the required connection-time restrictions before future delivery is implemented.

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

Vitest checks portable contracts, the browser HTTP client, and authentication/workspace
forms and flows. Jest with ts-jest preserves decorator metadata for Nest HTTP tests and
checks configuration validation. Integration tests use real PostgreSQL and Redis in
isolated test schemas/namespaces to verify sessions, permissions, and tenant isolation.
CI applies migrations, builds both applications, and performs HTTP smoke tests,
including protected-page redirects. CI does not deploy or push code.

Phase 1 establishes authentication and tenancy; Phase 2 adds workspace-scoped endpoint
and destination configuration. Phase 3 stores original webhook bytes and redacted metadata,
enforces signatures/idempotency/limits, and exposes workspace-scoped event history. The
event and outbox row are written atomically; the dispatcher and delivery worker remain
Phase 4. See [ingestion architecture](ingestion.md). Global automatic body parsing is
disabled in favor of bounded raw ingestion parsing and JSON management parsing; only
canonical ingestion POST routes bypass CSRF. Authentication and ingestion share the
atomic Redis limiter implementation while using separate quotas and key namespaces.
See [Phase 1 verification results](phase-1-verification.md). Liveness
remains separate from dependency readiness; add a readiness endpoint before deployment.
Production also needs trusted ingress configuration, account recovery and verification,
structured audit logs, metrics, and deployment-specific shutdown behavior. Future
resource queries must enforce the workspace scope described in the authentication design.
