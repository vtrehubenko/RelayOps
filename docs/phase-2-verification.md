# Phase 2 verification

Completed locally on 2026-12-12 in Ubuntu WSL with Docker Desktop PostgreSQL and Redis.
This phase implements endpoint and destination configuration; ingestion and delivery
remain later roadmap phases.

## Delivered functionality and changed areas

- `apps/api/prisma`: WebhookEndpoint and Destination models, unique public IDs, workspace
  indexes, and a composite foreign key preventing cross-workspace destination attachment.
  The additive migration `20261212190000_webhook_configuration` was generated and applied
  locally without resetting existing data.
- `packages/shared/src/endpoints.ts`: portable strict Zod contracts and public response
  types. Unknown ownership fields and empty updates are rejected.
- `apps/api/src/endpoints`: eight workspace-scoped endpoints for list/create/read/update,
  owner-only writes, member reads, stable random ingestion IDs, activation/deactivation,
  write-only encrypted signing secrets, and destination URL/DNS validation.
- `apps/web`: protected `/endpoints` and `/endpoints/:endpointId` screens, creation/edit
  forms, copying reserved URLs, secret replacement/removal, destination management,
  loading/error/empty states, and navigation from the dashboard/sidebar.
- API environment validation, shared authorization exports, the isolated integration
  runner, README, architecture documentation, and roadmap were updated.

See [endpoint architecture and API reference](endpoints.md) for all paths, response rules,
encryption-key operations, ownership, and future delivery requirements.

## Executed checks

| Check                                   | Result                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| Strict workspace typecheck              | Passed                                                                               |
| Workspace lint                          | Passed; corrected form also rechecked after its final edit                           |
| Production build                        | Shared contracts, NestJS API, and Next.js passed                                     |
| Shared tests                            | 8 passed                                                                             |
| API unit/HTTP/security tests            | 42 passed                                                                            |
| Frontend component/flow tests           | 18 passed                                                                            |
| Real PostgreSQL/Redis integration tests | 22 passed                                                                            |
| Prisma                                  | Generation, schema validation, and migration deployment passed                       |
| HTTP smoke                              | Built application health, CORS, Swagger, landing page, and protected redirect passed |
| Live DNS validation                     | Public HTTPS destination resolved and passed policy; no HTTP request sent            |
| Formatting                              | Passed                                                                               |

Total: 90 automated tests, plus smoke and live DNS checks. Endpoint integration tests
exercise real database constraints and sessions, while injecting deterministic DNS
answers; separate security tests cover mixed public/private answers and resolver failures.
The live DNS check exercises the actual resolver for a public domain.

Tests cover cross-workspace and cross-endpoint ID substitution, member write rejection,
stable URLs, activation changes, secret preservation/replacement/removal, authenticated
encryption failures, missing key behavior, input rejection, and API documentation.
Frontend tests cover workspace-specific data and form resets, role-sensitive controls,
validation, creation/editing, server errors, and clearing the secret field after saving.

A manual browser walkthrough and mobile visual inspection were not performed for this
phase. Hosted GitHub CI has not run for these changes because no push was requested.

## Local operation and limitations

The migration is already applied and a local encryption key was generated in the ignored
API `.env` without displaying its value. No secrets or generated files are committed.
Preserve and separately back up that key. Restart an existing development process with
Ctrl+C and `pnpm dev` from `/mnt/d/RelayOps` to load the new code and environment.

Configuration writes belong to workspace owners; members have read access. Deactivation
preserves references; hard deletion and pagination are deferred. Ingestion URLs are
reserved, not live event receivers. Secret configuration does not yet verify signatures.
There is no delivery, outbound probe, or redirect following in Phase 2.

Destination validation at save time does not defeat later DNS changes. Phase 4 must add
connection-time address validation/pinning, TLS hostname verification, redirect policy,
request limits, and egress controls before outbound delivery can be enabled. Encryption
key rotation requires a future explicit re-encryption procedure.

Next: Phase 3 webhook ingestion, including durable event storage, payload/header handling,
signature verification, idempotency, rate limits, and event history.
