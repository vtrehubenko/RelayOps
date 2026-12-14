# Phase 3 verification

Report finalized on 2026-12-14. Implementation and functional checks were performed in
Ubuntu WSL with Docker Desktop PostgreSQL and Redis. Phase 3 provides durable webhook
ingestion and event inspection; delivery remains Phase 4.

## Delivered functionality and changed areas

- `apps/api/prisma`: WebhookEvent and WebhookOutbox models, body format enum, indexes
  for workspace/endpoint history, and endpoint-scoped idempotency uniqueness. The additive
  migration `20261212220000_webhook_ingestion` was applied without resetting existing data.
- `packages/shared/src/events.ts`: portable event contracts and validated pagination/filter
  inputs. History is capped at 100 events per page and omits payloads from list responses.
- `apps/api/src/ingestion`: public POST ingestion, exact-byte HMAC verification, 256 KiB
  raw body limit, JSON validation, header redaction, idempotency, and atomic event/outbox
  persistence before acknowledgement. Compressed bodies are rejected.
- `apps/api/src/events`: authenticated, workspace-scoped history and event detail queries.
  Cursor and endpoint filters cannot access another workspace's data.
- `apps/api/src/common`: a reusable Redis limiter shared by authentication and ingestion,
  with separate key namespaces and quotas; Redis failures reject requests safely.
- `apps/api/src/configure-app.ts`: explicit bounded raw/JSON parsing. Only canonical
  ingestion POST routes bypass management CSRF checks.
- `apps/web`: `/events` and `/events/:eventId`, endpoint filtering, cursor pagination,
  workspace switching, escaped text/base64 payload inspection, and redacted header display.
- Smoke tests, API documentation, README, architecture, and roadmap were updated.

## API and scheduling decisions

| Method | Path                                       | Purpose                                                                 |
| ------ | ------------------------------------------ | ----------------------------------------------------------------------- |
| POST   | `/ingest/:publicId`                        | Receive an event; no session required, signature required if configured |
| GET    | `/workspaces/:workspaceId/events`          | Member-only event history with endpoint filter and pagination           |
| GET    | `/workspaces/:workspaceId/events/:eventId` | Member-only original payload and redacted metadata                      |

The acknowledgement is 202 only after PostgreSQL commits both the event and its outbox
row. The same idempotency key and content return the original event ID; conflicting reuse
returns 409. Concurrent duplicate requests are coordinated by a database unique constraint.
No dispatcher runs in this phase. The outbox retains pending work for the future worker;
its required crash recovery and backlog policy are documented in [ingestion.md](ingestion.md).

## Executed checks

| Check                              | Result                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| Workspace typecheck                | Passed                                                                                            |
| Workspace lint                     | Passed; smoke script checked again after adding an explicit Buffer import                         |
| Production build                   | Shared contracts, NestJS API, and Next.js passed                                                  |
| Shared contract tests              | 9 passed                                                                                          |
| API unit/HTTP/security tests       | 46 passed                                                                                         |
| Frontend component/flow tests      | 23 passed                                                                                         |
| PostgreSQL/Redis integration tests | 35 passed                                                                                         |
| Prisma                             | Client generation, schema validation, and migration deployment passed                             |
| Built application HTTP smoke       | Health, CORS, OpenAPI, oversized-ingestion rejection, landing page, and protected redirect passed |
| Formatting                         | Passed                                                                                            |

Total: 113 automated tests, plus built application HTTP smoke checks. Six concurrent
requests with one idempotency key produced one event and one outbox row. A database
constraint deliberately rejecting outbox insertion caused the entire event write to roll
back and returned 503. Tests also cover exact-byte signatures, unsigned requests, corrupt
encrypted secrets, malformed JSON, binary bodies, the size boundary, compressed payloads,
Redis quotas, an injected Redis command failure and recovery, and tenant isolation.

The integration runner applies migrations in a random schema and removes only its own
schema and Redis namespace. A manual browser walkthrough/mobile visual inspection was
not performed for Phase 3; frontend behavior was checked with component tests and builds.

The previously completed Phase 1–2 commits were pushed through `03a6c6b`, and their
[GitHub CI run](https://github.com/vtrehubenko/RelayOps/actions/runs/49030249885) passed.
Phase 3 commits remain local and have no hosted CI result yet.

## Manual actions and limitations

The migration is already applied locally. Restart an existing `pnpm dev` process from
`/mnt/d/RelayOps` to load the new code. Create or activate an endpoint, copy its ingestion
URL, and send a POST request as shown in the README. Refresh Events to inspect the result.

Configured secrets require the documented `X-Hub-Signature-256` HMAC-SHA256 scheme;
other provider schemes are not supported. There is no signature timestamp/freshness
window. Replay deduplication requires a stable sender-supplied idempotency key. Unsigned
endpoints accept requests from anyone who knows their URL.

Payloads preserve original data and can contain secrets or personal data. Production needs
retention/deletion rules, storage quotas, audit logs, storage encryption, and trusted
ingress/client-IP handling. Body limits precede rate-limit guards; ingress must also bound
connections and upload duration. These changes do not constitute a public deployment.

Next: Phase 4, outbox dispatch, asynchronous delivery and attempt history. Define target
snapshots, an explicit policy for the existing backlog, idempotent jobs, and connection-time
SSRF controls before enabling any outgoing HTTP requests.
