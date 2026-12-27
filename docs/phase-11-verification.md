# Phase 11 — Testing and quality assurance

## Running the checks

Use the repository's Node and pnpm versions. Start PostgreSQL and Redis and supply
the API's development database and Redis settings. Use a disposable database or
an account with permission to create schemas. Delivery tests require OpenSSL.
The browser and live suites share ports 3001 and 3197, so stop the development
servers first. The HTTP smoke test uses ports 3100 and 3101.

```sh
pnpm install --frozen-lockfile
pnpm db:generate
pnpm exec playwright install --only-shell chromium
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:smoke
pnpm test:live
pnpm test:e2e
```

On Linux, use `pnpm exec playwright install --with-deps --only-shell chromium`
when the browser needs system libraries and you can install packages. The workflow
uses that command on its Ubuntu runner. The local WSL verification used temporary
copies of the Ubuntu libraries from libnspr4, libnss3 and libasound2t64.

## Test boundaries

`scripts/integration.mjs` creates a random PostgreSQL schema, applies the migrations
and uses the same random identifier as a Redis prefix. It cleans up the test schema
and namespaced keys on exit. Each run uses an ephemeral encryption key. The server
fixture in `scripts/live-smoke.mjs` checks the local API rewrite, starts the built
Nest and Next applications, and waits for child processes to exit before cleanup.
It requires the default local API origin at build time.

`scripts/browser.mjs` drives two separate Chromium contexts through the real web
forms with random accounts. The test signs the original bytes locally and sends
them to the ingestion URL shown in the UI after checking the host, path and port.
The server fixture disables outbound delivery. The integration suite exercises
the worker separately with a controlled HTTPS receiver and a temporary certificate.
No application routes, production database models or migrations changed.

## Coverage

| Scenario                            | Evidence                                                                                                                                                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication and tenant isolation | Browser registration, workspace creation, HttpOnly cookie, sign-out, protected redirect and sign-in. A second account gets 404 for the first workspace's event, and its own UI cannot display the payload.                                                                                    |
| Ingestion and rendering             | A modified request fails signature verification. Repeating the valid request returns the same event ID. The browser displays one verified event, literal markup and redacted headers.                                                                                                         |
| HTTP 500 and restart                | A real HTTPS 500 schedules a retry. The first Nest worker context closes. A new context consumes the persisted schedule and receives 204 with the same bytes and delivery key. The second attempt starts no earlier than the recorded deadline.                                               |
| Redis interruption                  | A loopback TCP link drops the publisher connection to Redis. Failed publication releases the outbox lease without consuming a delivery attempt. After reconnecting, the queue contains exactly one job for that delivery. The Redis server stays running.                                     |
| HTTP 429 and timeout                | Existing tests cover Retry-After, retry deadlines, request timeouts, dead-lettering, concurrent claims and stale processing leases.                                                                                                                                                           |
| Resource limits                     | Eight simultaneous subscriptions for one session succeed. A ninth receives 429, another session can connect, and closing a socket restores capacity. Ingestion with 51 active targets leaves no event. Retrying with 50 targets creates exactly 50 deliveries even after a duplicate request. |
| Unit and component regression       | Shared validation, API security, TLS and retry rules, React forms, workspace switching, delivery actions, live updates and analytics run alongside the integration checks.                                                                                                                    |

## Verification results

All 217 tests passed locally, comprising 15 shared contract tests, 85 API unit
tests, 45 frontend tests and 72 database integration tests. The build, TypeScript,
ESLint, Prettier, HTTP smoke test, live WebSocket suite and Chromium flow passed.
The dependency audit reported no known vulnerabilities.

Commit `55962e8` adds delivery and resource-limit regressions with the local
Redis link and HTTPS receiver. Commit `fc371ce` adds Playwright, the two-account
browser test, shared server lifecycle management and the CI steps for the live
and browser suites.

The [successful GitHub Actions run](https://github.com/vtrehubenko/RelayOps/actions/runs/50040376622)
verified the dependency installation fix in `2a10f99`. The expanded Phase 11
workflow was verified locally through its individual commands.

## Limitations

The browser suite covers desktop Chromium on local HTTP. Production TLS, external
provider accounts, other browsers, mobile layouts and load tests remain outside
this run. The restart test recreates the worker within one Node process. Separate
lease-recovery tests cover abandoned work. The Redis interruption affects one
connection and does not simulate loss of an entire Redis cluster. The next planned
phase is deployment and observability.
