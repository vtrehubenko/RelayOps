# Phase 1 verification

Verified locally on 2026-12-12 using Ubuntu WSL, with PostgreSQL and Redis supplied by
Docker Desktop. The implementation scope is authentication and multi-tenant workspaces;
later roadmap phases remain unimplemented.

## Delivered behavior

- Registration, login, logout, current user, expiring and revocable cookie sessions.
- Workspace creation/list/details and owner-only name updates; creation atomically adds
  the owner membership. Backend membership checks enforce tenant isolation.
- User, Session, Workspace, and WorkspaceMember Prisma models, constraints, indexes,
  and the committed initial migration.
- Six frontend routes: landing, registration, login, onboarding, dashboard, and settings.
  Protected server layouts, workspace switching, profile dropdown, validation, loading,
  errors, and session expiry handling use real API data.
- Same-origin API proxy, shared Zod contracts, password/session hashes, CSRF checks,
  strict credentialed CORS, production cookie policy, and Redis authentication limits.

See [API routes and local operation](../README.md) and
[security and data-model decisions](authentication.md).

## Executed checks

| Check                                | Result                                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Build                                | Shared contracts, NestJS API, and Next.js production build passed                                  |
| Lint and typecheck                   | Passed                                                                                             |
| Formatting and Git whitespace checks | Passed                                                                                             |
| Shared contract tests                | 5 passed                                                                                           |
| API unit/HTTP tests                  | 12 passed                                                                                          |
| Frontend tests                       | 12 passed, including validation, successful login, creation, switching, logout, and expiry         |
| PostgreSQL/Redis integration tests   | 12 passed                                                                                          |
| Prisma                               | Client generation, schema validation, and migration deployment passed                              |
| Built application HTTP smoke         | Health, CORS, OpenAPI, landing page, and protected-route redirect passed                           |
| Full-stack HTTP through Next.js      | Registration, two workspaces, protected SSR, logout/login, and another user's denied access passed |
| Interactive browser                  | Registration, two workspaces, switching, owner rename, logout, and access after login passed       |

The 41 automated tests are supplemented by the HTTP smoke and interactive checks.
The last login navigation adjustment (directly to dashboard) was verified by a frontend
test and rebuilt successfully after the browser walkthrough. Desktop layout was inspected;
a separate mobile browser walkthrough has not been performed.

Integration tests create a random database schema and Redis namespace, apply migrations,
and remove only their own resources. Temporary accounts/workspaces from manual HTTP and
browser verification were removed without resetting application data.

## CI and local operations

The previous Phase 0 [hosted CI run](https://github.com/vtrehubenko/RelayOps/actions/runs/48826154050)
passed for commit `2620932`. The Phase 1 workflow now includes migration deployment and
database integration tests, but has not run on GitHub because these changes have not
been pushed. Local checks do not substitute for a hosted run.

The initial migration is already applied to the local development database. With Docker
running, start the application from WSL in `/mnt/d/RelayOps` using `pnpm dev`.
For another checkout, follow the README setup and run `pnpm db:deploy` before startup.
No default account is created; register through the interface.

## Known limitations and next phase

Email verification, password recovery, OAuth, MFA, invitations, session cleanup jobs,
and production audit logging are deferred. Authentication limits currently share the
Next.js proxy's observed IP; trusted client-IP handling is required before public launch.
Workspace selection is in memory and resets on full reload. Production requires HTTPS
and deployment-specific security configuration. Health reports liveness, not readiness.

Recommended next work is Phase 2: workspace-scoped webhook endpoints and destinations,
with membership enforcement and SSRF controls before outbound URLs are executed.
