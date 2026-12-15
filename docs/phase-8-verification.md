# Phase 8 — Analytics and reporting

Verified locally on 2026-12-15 in Ubuntu WSL with PostgreSQL and Redis.

## Using the report

Open **Analytics** at `/analytics` after signing in. The default window includes today
and the preceding 29 UTC days. Choose 7, 30 or 90 days for an immediate update.
For a custom report, choose an endpoint and dates, then select **Apply filters**.
Use the pointer, arrow keys, Home or End to inspect a day. **Download CSV** saves
daily event counts, successful deliveries, failed deliveries and success percentages
for the applied filters. Missing rates produce empty CSV fields.

## API and definitions

`GET /workspaces/:workspaceId/analytics?from=2026-12-01&to=2026-12-15` requires a
session and workspace membership. Both dates are required in YYYY-MM-DD format.
An optional `endpointId` UUID restricts all dimensions to one endpoint. The API
returns 400 for malformed filters, reversed dates or more than 366 inclusive days,
401 without a session and 404 for an inaccessible workspace or endpoint.

- Events use the time of receipt. Deduplicated requests do not create extra events.
- Deliveries use the latest completion time and current status. Success rate equals
  successful deliveries divided by successful plus failed deliveries. Failures
  include FAILED and DEAD_LETTERED. Pending, processing, scheduled and cancelled
  deliveries are excluded. The overall rate uses the whole period's counts.
- Days with no events have zero volume. Days without completed deliveries have
  a null success rate. Endpoints with completed deliveries are ranked by failure
  percentage, then failure count. Links open the current endpoint configuration.
- Response times use individual attempts completed in the window with both an
  HTTP status and a measured duration, including retries, HTTP errors and zero
  milliseconds. PostgreSQL computes the mean and interpolated P50, P95 and P99.
  No samples yield null values. HTTP errors rank up to ten status codes from
  400 through 599 by attempt count, then by ascending status code.

## Implementation and commits

- `73dbb81` updates `apps/api/prisma/schema.prisma` and adds migration
  `20261215160000_analytics_indexes`. Three indexes support workspace completion
  ranges on deliveries and attempts, plus delivery ranges by endpoint. Existing
  event indexes cover receipt dates. The local database is up to date.
- `77a14be` adds query validation and types in `packages/shared/src/analytics.ts`
  and the guarded route and service in `apps/api/src/workspaces`. Parameterized SQL
  groups data within one repeatable-read transaction. The API fills missing days
  and computes rates from grouped counts. No raw payloads are read for the report.
- `8cfa63f` adds the protected page, analytics components, tests, styles, navigation
  and live refresh integration under `apps/web`. TanStack Query separates workspaces
  and filter sets. Active reports refresh on sync, reconnect, configuration changes
  or manual refresh. The periodic sync normally runs every 30 seconds.
- `422b340` extends `scripts/live-smoke.mjs` to check a filtered one-day report
  through the production web build immediately after ingesting a webhook.

## Verification and limitations

All 187 tests passed locally, including 12 shared, 75 API unit, 61 integration
and 39 frontend tests. Coverage includes UTC boundaries and leap day, tenant
isolation, mixed completion states, retries, interpolated percentiles, missing
and zero values, keyboard inspection, CSV data, filter changes and error recovery.
Prisma validation and generation, migration deployment, build, type checks, lint,
HTTP smoke checks and the WebSocket and analytics smoke check passed.

Replaying a delivery can change past daily outcomes because its completion time
resets. Individual attempts retain their own completion dates. Endpoint names
reflect current configuration. Exact percentiles require sorting measured samples.
Large-volume load testing, manual browser inspection and hosted CI were not run.

On another installation, run `pnpm db:deploy` with PostgreSQL running, then start
the apps with `pnpm dev`. No new environment variables are required. For the live
smoke test, stop dev servers and follow the [Phase 7 setup](phase-7-verification.md).
The next planned phase covers integrations and notifications.
