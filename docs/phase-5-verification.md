# Phase 5 verification

2026-12-15 · Ubuntu WSL, Docker Desktop PostgreSQL and Redis.

## What changed

- `apps/api/prisma`: migration `20261215110000_delivery_retries` adds CANCELLED,
  the attempt limit, replay offset, indexed retry deadline and manual attempt marker.
  Generation and validation passed. The migration ran on both a fresh test schema
  and the existing local database without resetting it.
- `apps/api/src/delivery`, `config` and `ingestion`: persist the retry decision with the
  attempt result, recover due work through BullMQ, limit concurrency and preserve
  original targets, delivery IDs and attempt history across manual runs.
- `packages/shared/src` and `apps/api/src/events`: support the failed-only event filter,
  attempt budgets, retry times, manual attempts and validated action bodies.
- `apps/web/components/event-history.tsx` and `delivery-history.tsx`: filter failures,
  inspect attempts and confirm owner-only cancellation or replay.
- [Delivery design](delivery.md) documents the two POST routes, event query filter,
  status transitions, concurrency limits, duplicate handling and timing rules.

## Local checks

170 tests passed: 10 shared contract tests, 75 API tests, 30 frontend tests and
55 integration tests. Integration used a separate schema and Redis namespace, with
a local TLS receiver. No user payload was sent to an external service.

Workspace lint, type checking, formatting and production builds passed. The built
applications passed HTTP smoke checks, including OpenAPI exposure of both actions,
health, CORS, payload limits, frontend HTML and the protected page redirect.

The receiver returned 429 with Retry-After, then 204. The test verified the saved
minimum delay, reconciliation via BullMQ, and stable idempotency key. Other tests
covered duplicate claims, permanent rejection, exhausted budgets, a crash on the
last attempt, cancellation of queued work, tenant permissions, concurrent replay
requests, preserved history, UI confirmations and filters.

## Operations and limits

Follow [startup instructions](../README.md) to restart the API and worker together.
Delivery remains opt-in. The default budget is five attempts per run; each worker
process defaults to one active job. Old failures are never automatically replayed.
The schedule is durable but not precise to the millisecond. A receiver must deduplicate
requests, including after a crash. Cancellation does not interrupt an active request.
The dead-letter store is a filtered set of PostgreSQL records, not another Redis queue.

No hosted CI, manual browser walkthrough or load test was performed. Phase 6 is the
core frontend dashboard.
