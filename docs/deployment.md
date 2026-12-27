# RelayOps deployment and recovery

## Deployment model

Use one dedicated Linux VM per environment with persistent disk, a host TLS proxy
and Docker Compose. This keeps fixed costs and the number of services low while
allowing a continuously running BullMQ worker, PostgreSQL and Redis. A single VM
has a single failure domain and upgrades interrupt traffic. Use separate hosts
and secrets for the demo and production. Plan a managed database or redundant
infrastructure if downtime or restoring from backup is unacceptable.

The root Dockerfile builds `api` and `web` targets. The API image also runs the
worker and the Prisma migration job. Next.js uses a standalone build with a
fixed internal rewrite to `http://api:3001`. Both app containers run as the
unprivileged Node user. The release stack publishes only loopback web and API
ports. The existing `docker-compose.yml` remains the development stack.

**Publishing either environment requires explicit owner approval.** No server
or public hostname is provisioned by a push. For a local rehearsal, run
`pnpm test:containers` with Docker and Compose available. It builds images,
uses fresh random credentials, separate volumes and dynamic loopback ports,
and removes its temporary project after the checks.

## Host preparation

1. Install Docker Engine, a recent Compose plugin supporting `!override` and
   `up --wait`, Bash, Python 3 and Caddy. Give a dedicated `relayops` account
   Docker access and a private writable `/srv/relayops`. Treat that access as
   administrative. Limit incoming traffic to the TLS proxy and controlled SSH.
2. Configure DNS and install [the Caddy site](../deploy/Caddyfile) on the host.
   Give Caddy only the hostname and port settings. The proxy routes `/ingest/*`
   directly to the API. Browser requests, including WebSocket upgrades, use Next.
   Configure upstream traffic limits, egress filtering and request log redaction.
   Forwarded client IPs are untrusted and some rate limits apply per proxy IP.
3. Put settings in `/etc/relayops/production.env` or `/etc/relayops/demo.env`,
   readable only by the deployment account. Generate three independent 32-byte
   random values with `openssl rand -hex 32` and store them securely. Preserve
   them across updates. Do not copy a production database or key into the demo.

| Setting                                      | Required value                                                                                                                               |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `RELAYOPS_HOST`                              | DNS name without a scheme, port or path. The origins use HTTPS.                                                                              |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD`        | Independent secrets. Use hex to avoid URL parsing and shell interpolation problems.                                                          |
| `SECRETS_ENCRYPTION_KEY`                     | Independent 64-character hex key. Back it up separately.                                                                                     |
| `PAYLOAD_RETENTION_DAYS`                     | Explicit 1–365 day policy. Eligible historical bodies and headers are permanently removed. The demo forces one day.                          |
| `API_BIND_PORT`, `WEB_BIND_PORT`             | Defaults are 3301 and 3300. Match the Caddy settings.                                                                                        |
| `ALLOW_REGISTRATION`                         | Leave false unless public signup has been approved.                                                                                          |
| `DELIVERY_ENABLED`, `DELIVERY_ALLOWED_HOSTS` | Default off. To enable the production worker, set true and list approved exact DNS names. See [production policy](phase-10-verification.md). |

Use only the documented settings. The release script sets the project, profile
and release ID. A changed PostgreSQL password in the file does not rotate a
password in an existing volume.

## Release and rollback

Configure GitHub environments named `demo` and `production` with required
reviewers and main-only deployment rules. Each needs its own `RELEASE_SSH_HOST`
(hostname), `RELEASE_SSH_KEY` (dedicated private key) and `RELEASE_KNOWN_HOSTS`
(independently verified OpenSSH host key entry). Keep runtime settings on the host.
The normal push and pull request workflow runs tests only. After approval, manually
run CI on main and select the intended target. The default is `checks-only`.

The release job transfers the checked Git archive over SSH. The host builds
images tagged with the commit SHA. [The release script](../deploy/release.sh)
stops writers, creates a PostgreSQL archive, checks the archive directory and
starts the stack. The one-shot `migrate` service runs `prisma migrate deploy`
before the API and worker start. Readiness gates the web service. Success updates
`/srv/relayops/<target>.current`. Check the external home page, `/api/health/ready`
and a signed test event before accepting traffic.

Use backwards-compatible migrations, separating additions, backfills and eventual
removals. A failed migration can leave the service stopped. Inspect the migration
logs and database state before retrying. Do not reset the production schema.
If the current schema is compatible, run the release script from the previous
reviewed archive with its full original SHA and target. This changes application
code only. For incompatible schema changes use a forward fix or the recovery
procedure below, with explicit approval for any data replacement.

## Account setup and demo

In the current release directory define a helper for the selected target.

```bash
target=demo
cd "$(cat /srv/relayops/$target.current)"
export RELEASE_ID=$(basename "$PWD" | cut -d. -f1)
args=(-p "relayops-$target" --env-file "/etc/relayops/$target.env" -f compose.release.yml)
if [[ $target == demo ]]; then args+=(-f compose.demo.yml); else args+=(--profile delivery); fi
dc() { docker compose "${args[@]}" "$@"; }
dc ps -a
```

With registration closed, feed a private JSON object with `name`, `email` and
`password` from a secret manager to `dc exec -T api node dist/provision.js` on
standard input. Never pass the password as an argument. Production users create
their workspace on first login. The demo override disables signup and outbound
delivery. Each guest gets a separate sample workspace as a member and a signed
synthetic invoice event. Share access privately. A duplicate email fails without
changing the existing account. If seeding fails after account creation, inspect
the account before retrying. Use synthetic data only. Users can create additional
workspaces. This is a controlled demonstration, not an anonymous public sandbox.

## Monitoring

- `GET /health` checks API liveness. `GET /health/ready` checks access to the
  migrated event schema and authenticated Redis. Checks share an in-flight
  request, cache for one second and return 503 on timeout or shutdown. Browser
  clients can use the same routes prefixed with `/api`.
- The worker exposes `127.0.0.1:3002/ready` inside its container. Its consumer
  must be running with a ready Redis client and a successful dispatcher tick
  within 20 seconds. Inspect with `dc ps -a`. A failed Docker health check
  needs investigation even if the process is still running.
- Inspect `dc logs --since 15m api worker`. Structured production request logs
  contain a generated request ID, method, route template, status and elapsed time.
  Match `X-Request-Id` to investigate an error. Each worker emits BullMQ counts
  once per minute. Monitor sustained increases in waiting jobs, repeated HTTP
  5xx responses, unhealthy services, missing snapshots, disk pressure and backup age.
  Check workspace analytics for business delivery outcomes. BullMQ job failures
  and failed destination responses have different meanings.
- SIGTERM drains HTTP requests, closes live connections, and stops worker polling
  before closing the queue. The process deadline is 45 seconds. Compose allows
  55 seconds. Interrupted deliveries can be retried with their original keys.

## Backup and recovery

Keep encrypted off-host PostgreSQL archives on an independent schedule and
regularly test restore. A pre-release local dump alone cannot survive VM loss.
Use restricted file permissions and a retention schedule consistent with the
data policy. The Redis volume uses AOF. PostgreSQL holds the durable delivery
schedule. A fresh Redis instance loses sessions' rate counters and queued jobs,
and the dispatcher reconciles nonterminal work.

```bash
umask 077
archive="/srv/relayops/backups/$target/manual-$(date -u +%Y%m%dT%H%M%SZ).dump"
dc exec -T postgres pg_dump -U relayops -Fc relayops > "$archive"
dc exec -T postgres pg_restore --list < "$archive" > /dev/null
```

Restore only trusted archives. On an isolated recovery host with workers and
outbound delivery disabled, create a **new empty database** and restore into it.
See the [PostgreSQL 17 restore reference](https://www.postgresql.org/docs/17/app-pgrestore.html).

```bash
dc exec -T postgres createdb -U relayops recovery_check
dc exec -T postgres pg_restore -U relayops --exit-on-error --no-owner -d recovery_check < "$archive"
dc exec -T postgres psql -U relayops -d recovery_check -c 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL'
```

Verify migration history, expected workspace counts, secret decryption with the
matching key and outstanding deliveries. For cutover, use a fresh, isolated
stack with the archive restored into its empty `relayops` database before
starting the API. Never attach a stale Redis volume. Reconcile requests that
could already have reached receivers, and invalidate restored sessions and
revoked keys as appropriate before opening access. Switch routing only after
validation. Retain the former host offline until rollback is no longer needed.

## Phase 12 verification

The local run passed 219 tests across shared contracts (15), API unit and HTTP
tests (86), frontend components (45) and database integration tests (73).
The workspace build, type checking, lint, formatting, HTTP smoke test, live
WebSocket checks and two-account Chromium flow passed. Caddy validated the
site configuration offline. Bash accepted the release script syntax.

The disposable container run built both images, applied all eight existing
migrations, restored an archive into a new database and checked migration history.
It observed readiness failure and recovery across a Redis stop and restart,
checked graceful shutdown and verified demo login with a secure session cookie,
a signed sample and zero outgoing deliveries. The stack was removed afterward.
This phase adds no database migrations.

- `1ef7bbb` adds structured logging, readiness and shutdown behavior.
- `e87e44f` adds production containers, demo provisioning and recovery tests.
- `e438395` adds container CI, manual release controls and the TLS site template.

Remote SSH release, public DNS, certificate issuance and off-host backup storage
require an approved host and were not exercised. Phase 13 covers portfolio presentation.
