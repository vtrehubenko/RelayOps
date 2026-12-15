# Phase 4 verification

Report date: 2026-12-15. Checks run in Ubuntu WSL with the existing Docker Desktop
PostgreSQL and Redis services. No user payload was sent to an external destination.

## Implementation and changed areas

- `apps/api/prisma`: Delivery and DeliveryAttempt, status/error enums, composite tenant
  foreign keys, destination snapshots, attempt uniqueness, and outbox eligibility/claims.
  The additive `20261214203000_delivery_worker` migration preserves existing events and
  defaults their outbox eligibility to false. It was applied locally without a data reset.
- `apps/api/src/ingestion`: event, eligible outbox and active destination snapshots commit
  together. Duplicate ingestion keeps the original targets even after configuration edits.
- `apps/api/src/delivery`: BullMQ publication, leased outbox claims, nonterminal work
  reconciliation, token-guarded attempt processing, bounded HTTPS transport, and read APIs.
- `apps/api/src/worker.ts`: separately runnable Nest context, graceful SIGINT/SIGTERM
  shutdown, no HTTP listener. `pnpm dev` continues to run the API/web applications only.
- `packages/shared/src/deliveries.ts`: portable response contracts and pagination inputs.
- `apps/web/components/delivery-history.tsx`: paginated destinations, state, attempt count,
  HTTP status, duration, error classification, refresh/error/empty states, and tenant reset.
- README, architecture, endpoint/ingestion design, smoke checks, and integration runner
  describe and verify the new pipeline.

## Architecture and APIs

See [delivery design](delivery.md) for the at-least-once guarantee, snapshot/cutover policy,
timeout semantics, failure classification, and crash recovery. PostgreSQL remains the source
of truth. Redis jobs contain only delivery IDs; deterministic IDs and database claims
prevent concurrent duplicate processing. A receiver may see a duplicate after a crash
between accepting a request and persisting its outcome, so it must deduplicate delivery IDs.

| Method | Path                                                  | Access / response                            |
| ------ | ----------------------------------------------------- | -------------------------------------------- |
| GET    | `/workspaces/:workspaceId/events/:eventId/deliveries` | Member; cursor pagination, limit 1–100       |
| GET    | `/workspaces/:workspaceId/deliveries/:deliveryId`     | Member; latest 100 attempts, truncation flag |

The worker revalidates all DNS results, pins the selected public IP, verifies the original
TLS name, refuses redirects, and forwards exact body bytes with a fixed safe header set.
Neither incoming authorization/cookies/signatures nor response bodies are forwarded/stored
as delivery metadata. No production bypass permits internal targets or untrusted TLS.

## Executed checks

All 156 automated tests passed, along with HTTP smoke checks against the built applications.

| Check                                     | Result                                                            |
| ----------------------------------------- | ----------------------------------------------------------------- |
| Shared contract tests                     | 10 passed                                                         |
| API unit/HTTP/security tests              | 68 passed                                                         |
| Frontend component/flow tests             | 28 passed                                                         |
| PostgreSQL/Redis/BullMQ/HTTPS integration | 50 passed                                                         |
| Workspace lint                            | Passed                                                            |
| Workspace typecheck                       | Passed                                                            |
| Production build                          | Shared, API/worker and web passed                                 |
| Built application HTTP smoke              | Health, CORS, OpenAPI, delivery auth, body limit and pages passed |
| Prisma                                    | Generation, validation, additive migration deployment passed      |
| Formatting                                | Passed                                                            |

The HTTPS fixture creates an ephemeral certificate with OpenSSL, trusts it only inside
the test process, and closes/deletes its local resources afterward. Transport tests use
a test-only policy replacement to connect to that controlled localhost receiver while
keeping actual TLS verification enabled. Tests cover exact bytes/IDs, hostname rejection,
redirect rejection, HTTP failures, timeout including DNS, header limits and private DNS
results. A test failure exposed native errors crossing Jest's VM boundary; classification
now checks the structured error code without depending on an `instanceof Error` check.

The integration runner migrates a random schema and uses its own Redis namespace. The
delivery suite checks that the two match before starting. The runner removes only those
resources. Pipeline tests exercise atomic snapshot rollback, disabled
backlog, real BullMQ-to-HTTPS delivery, concurrency, expired claims, stale completions,
publication acknowledgement failure, missing/completed queue-job reconciliation, tenant
constraints, paginated reads, deactivation and graceful runtime shutdown. These simulate
crash boundaries through persisted state/fault injection, not a full machine failure.

Browser walkthrough and mobile visual inspection were not performed; frontend behavior
was verified with component tests and the production build. Hosted CI has not run for
the local Phase 3–4 commits. No push or deployment was performed.

## Activation and limitations

The local migration is applied, but delivery remains disabled by default. The built
worker was also verified to reject startup with `DELIVERY_ENABLED=false`. To use it:

1. Set `DELIVERY_ENABLED=true` in `apps/api/.env`; optionally set `DELIVERY_TIMEOUT_MS`
   (100–30000, default 10000). Stop an existing `pnpm dev` process.
2. From `/mnt/d/RelayOps`, run `pnpm build`, then `pnpm dev`. In another WSL terminal
   at the same path, run `pnpm worker`.
3. Configure an active public HTTPS destination and submit a new event. Old events and
   idempotent repeats do not gain targets. Open Events → event details and refresh deliveries.
4. Stop the worker with Ctrl+C. Stop running workers as well as disabling the API flag to
   pause all delivery; flag changes are startup configuration, not a live cancellation switch.

HTTP failures are terminal in Phase 4. Retryable classification does not schedule another
attempt; automatic backoff/retry limits, Retry-After, replay and dead-letter policy belong
to Phase 5. In-flight requests cannot be recalled by deactivation. Outbound signing and
destination credentials are not implemented. Response bodies are not retained, and success
means receiving 2xx headers, not verifying downstream business processing.

Queue history and event/attempt storage need retention policies before production. Worker
concurrency is currently one per process. Health/readiness, metrics, deployment shutdown
budgets, network egress controls, account security and storage quotas still need hardening.
An infrastructure outage can delay shutdown/recovery; no production availability claim is made.
