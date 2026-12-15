# Phase 6 — Workspace dashboard

Verified locally on 2026-12-15 in Ubuntu WSL with PostgreSQL and Redis.

## Routes and data

The shared shell links Overview, Endpoints, Destinations, Events, Deliveries, Failed
deliveries, Workspaces and Settings. On mobile, use the menu button. The theme button
stores a local browser preference. Endpoint and destination editing remain on endpoint
details. Open a delivery to inspect its attempts or follow the event link to the payload.
Owner actions use the existing [replay and cancellation rules](delivery.md).

All paths below are GET requests under `/workspaces/:workspaceId` and require both
authentication and membership. No schema migration or additional settings are needed.

- `/dashboard` returns the seven workspace metrics and daily event counts in a single
  PostgreSQL repeatable-read transaction. The activity list is fetched separately.
- `/destinations` returns a directory of configured destinations, without event bodies.
- `/deliveries` accepts `filter=failed|pending|successful`, optional destination name
  search or exact event/delivery UUID, and cursor pagination.
- `/events` adds endpoint name or exact event UUID search alongside the existing
  endpoint and failed-only filters. Both history routes accept `search` (1–80 characters),
  `order=asc|desc` (default newest first), `limit` (1–100) and `cursor`. Timestamps use
  the ID as a tie-breaker. Refresh starts over if a filtered cursor is no longer valid.

## Metric definitions

Counts are all-time for the active workspace, using the current delivery state.
Received events count stored events, not duplicate requests. Active endpoints count
enabled sources. Successful deliveries are SUCCEEDED. Failures combine FAILED and
DEAD_LETTERED. Pending jobs combine PENDING, PROCESSING and RETRY_SCHEDULED delivery
records, not all jobs in the shared Redis queue. Cancelled deliveries are excluded.
Success rate is successes divided by successes plus failures, expressed as a percentage.
Mean response time includes every measured attempt with HTTP status, including retries
and HTTP errors. A missing denominator or sample yields null, displayed as a dash.
The chart covers today and the previous six calendar days in UTC, including empty days.

## Implementation and verification

- `apps/api/src/{workspaces,events,delivery,endpoints}` and `packages/shared/src`:
  metric aggregation, query validation, pagination, directory and activity contracts.
- `apps/web/app` and `apps/web/components`: responsive public and authenticated pages,
  themed controls, navigation, searches, drill-downs and TanStack Query state scoped
  by workspace. The dashboard has manual refresh; WebSockets belong to Phase 7.
- 174 automated tests passed: 10 shared, 75 API, 56 integration and 33 frontend.
  Coverage includes tenant isolation, mixed outcomes, cancelled deliveries, missing
  versus zero measurements, cursor navigation, filters and keyboard theme switching.
- Production build, type checking, lint and HTTP smoke checks passed. Chrome screenshots
  covered the landing page at desktop and 390 px, plus sign-in at 360 px. Protected
  flows were tested through components and API integration, not an authenticated
  browser walkthrough. No hosted CI or load testing was performed.

Start with `pnpm infra:up` and `pnpm dev`, sign in and open `/dashboard`. Use the separate
worker for outbound delivery as described in the README. Dashboard totals aggregate
live tables; the configuration directories are filtered client-side. Evaluate indexing,
pagination of configuration lists and rollups before scaling to large workspaces.
