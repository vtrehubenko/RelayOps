# Phase 9 — Integrations and notifications

Verified locally on 2026-12-17. See [integration setup and examples](integrations.md).

## Scope and implementation

- `b9c8be1` adds `ApiKey`, `NotificationSettings`, `SlackAlert` and the provider
  field in `apps/api/prisma`. Migration `20261215180000_integrations` preserves
  existing endpoints as Generic. The local database is up to date.
- `a626521` adds provider selection, signed ingestion and redelivery detection in
  the endpoint forms, shared contracts and API endpoint and ingestion modules.
  GitHub and Stripe require secrets. The existing public POST route remains
  `/ingest/:publicId`.
- `fb41448` adds owner-only key management and notification settings under
  `/workspaces/:workspaceId` and read-only Bearer routes under
  `/v1/workspaces/:workspaceId` in `apps/api/src/integrations`. API keys are
  hashed. The Slack URL is encrypted and never returned. Authorization rechecks
  the key, tenant and requested scope for each request.
- `8144906` adds failure notifications to the delivery processor and live monitor.
  Slack runs independently of normal delivery dispatch. The database tracks
  retries by delivery and attempt. In-app messages contain identifiers only.
- `cd6a843` adds the protected `/integrations` page, navigation and settings
  components. Owners can issue and revoke keys, change workspace alerts and
  connect or disconnect Slack.

## Verification

All 198 automated tests passed locally. The suite includes 15 shared tests, 75 API
unit tests, 65 integration tests and 43 frontend tests. The integration runner used
a temporary PostgreSQL schema and Redis prefix. Tests covered cross-workspace
access, missing scopes, revocation, provider signatures, timestamp tolerance,
deduplication, Slack URL encryption, concurrent claims, transient failures and
disconnection. Frontend tests covered one-time token display, owner restrictions,
signature requirements, settings and live failure links.

Prisma validation and generation, migration deployment, build, type checking,
lint, formatting and HTTP smoke checks passed. Commit `dfada91` extends
`scripts/live-smoke.mjs`. The built Next.js proxy test passed for ingestion,
WebSocket updates, analytics, issuing a temporary key, reading scoped metadata
and receiving 401 immediately after revocation.

## Operations and limitations

Run `pnpm db:deploy` on other installations, then rebuild and restart the API,
web app and any enabled delivery worker. Use the same `SECRETS_ENCRYPTION_KEY`
on the API and worker. In-app alerts are enabled by default. Slack requires
explicit setup. No third-party service was configured during verification.

GitHub and Stripe used locally signed requests. Slack used a simulated HTTP client.
External accounts, hosted CI and a manual browser walkthrough were outside the
local checks. Each workspace can have one Slack channel. Keys are read-only and
remain active until revoked. Alert retention, key expiry and production safeguards
remain future work. The next planned phase is security and production hardening.
