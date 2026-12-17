# Phase 10 — Security and production hardening

## Upgrade checklist

1. Back up PostgreSQL and the existing encryption key separately. Review old events,
   unsigned endpoints, unexpired credentials and pending deliveries before rollout.
   Schedule the index creation for a maintenance window on large databases.
2. Run `pnpm install --frozen-lockfile`, `pnpm db:generate`, `pnpm db:deploy`
   and `pnpm build` on other installations. Stop old workers before changing policy.
3. Apply the server settings below to the API and worker. Keep secrets in server-side
   configuration. Restart the API, web application and any enabled workers.
4. Sign test requests with the correct provider secret. Confirm the receiver is
   approved before turning on delivery. Rotate legacy keys by switching each client
   to a new key and revoking the old one.

| Setting                                  | Production behavior                                                                                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                               | Set to `production` explicitly. Development accepts unsigned generic events.                                                                                                           |
| `WEB_ORIGIN`, `WEBHOOK_INGESTION_ORIGIN` | Exact HTTPS origins without a path or trailing slash. Use a trusted TLS ingress.                                                                                                       |
| `SECRETS_ENCRYPTION_KEY`                 | Required 32-byte key encoded as 64 hex digits. Preserve existing key material. Changing the key requires re-encryption.                                                                |
| `PAYLOAD_RETENTION_DAYS`                 | Required integer from 1 through 365. Choose a period under the applicable data policy.                                                                                                 |
| `ALLOW_REGISTRATION`                     | Defaults to false in production and true elsewhere. Enable only during approved signup periods. Existing users can sign in.                                                            |
| `DELIVERY_ENABLED`                       | Defaults to false. Enabling delivery requires an explicit list of hosts in production.                                                                                                 |
| `DELIVERY_ALLOWED_HOSTS`                 | Comma-separated exact DNS names, for example `hooks.example.com,hooks.slack.com`. No wildcards or URLs. Include Slack only when needed. Empty production lists block all destinations. |

## Retention and compatibility

**Setting a retention period in any environment enables irreversible removal of
eligible event bodies and captured headers, including historical data.** The
migration alone removes nothing. Leaving the setting unset in development disables
the scheduled cleanup. There is no implicit production retention period.

Migration `20261217120000_security_lifecycle` adds nullable `ApiKey.expiresAt` and
`WebhookEvent.payloadPurgedAt` columns and an index on purge time and receipt time.
The Nest API runs one batch per minute per process when configured, beginning after
one minute. Each batch removes up to 500 expired session rows and clears up to 200
event bodies and header sets older than the receipt-time cutoff. An event waits for
all pending, processing or retrying deliveries to finish. A backlog can delay cleanup.

The retention transaction skips locked event rows and rechecks eligibility after
locking. Owner replay takes the same workspace-scoped event lock. This prevents a
replay from reactivating a delivery during removal. The worker also checks the event
before sending. Failures are retried on later ticks. Metadata, original byte counts,
hashes, idempotency records, analytics and attempt histories remain available.
Backups, logs, already downloaded copies and downstream systems have independent lifetimes.

No new HTTP routes were added. Existing contracts changed as follows.

- `POST /auth/register` returns 403 when closed. Production omits Swagger and OpenAPI routes.
- `POST /ingest/:publicId` returns 401 for unsigned production events. Configure secrets
  on legacy generic endpoints before switching. Creation and secret removal enforce
  the same policy. The production worker refuses historical unsigned events.
- Workspace API key creation and listing include `expiresAt`. New keys expire after
  90 days. Legacy keys remain valid until revoked. Expired keys receive 401 on scoped reports.
- Workspace event details and delivery summaries include `payloadPurgedAt`. After
  removal the event has empty headers and null text and base64 fields. Event and
  delivery views explain unavailable replay. The owner replay endpoint returns 409
  for a removed body even if a stale client still offers the action.

## Security review and changes

| Area                      | Controls and implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and tenants      | `apps/api/src/auth` uses salted scrypt passwords, hashed opaque sessions, production host-only Secure, HttpOnly, SameSite=Lax cookies and a Redis budget of 600 requests per user per minute. Workspace guards and scoped database queries restrict resources. Owner checks protect mutations. The integration guard checks the key digest, workspace, expiration, revocation and scope.                                                                                                |
| HTTP and WebSocket        | `configure-app.ts`, `main.ts`, `live/live-gateway.ts` and `apps/web/next.config.ts` restrict origins and framing, suppress referrers and set transport and content headers. Management writes require the web origin and custom header. Only canonical ingestion POSTs bypass CSRF. API limits include 10-second header and 30-second request timeouts, 5-second keep-alive and 1,000 requests per socket. Live connections are capped at eight per session and 1,000 per API instance. |
| Input and data access     | Shared Zod contracts and API pipes validate inputs. Errors suppress unexpected field names and unknown route URLs. Requests reject compression and limit JSON to 100 KiB and webhook bodies to 256 KiB. Prisma filters and parameterized tagged SQL bind request values. Cleanup and replay use fixed SQL with bound values.                                                                                                                                                            |
| Ingestion and delivery    | `ingestion`, `endpoints` and `delivery` check signatures over original bytes, redact headers, and cap fan-out at 50 active targets per event. Excess targets return 503 without partial writes. Destination checks run before saving and sending. Approved hosts must resolve exclusively to permitted public addresses. HTTPS connections pin a validated address, verify TLS identity and never follow redirects.                                                                     |
| Secrets and data lifetime | AES-GCM binds signing and Slack secrets to their context. Header capture masks unknown fields and recognized credential patterns, and removes Content-Type parameters. `database/data-retention.ts`, event and delivery readers, shared contracts and web components implement the lifecycle above. Raw payloads can contain sensitive data.                                                                                                                                            |
| Dependencies              | Workspace manifests, overrides and lockfile update Vitest and Jest and pin transitive packages used by Prisma, BullMQ and test tooling. Revisit overrides, especially major version changes, as upstream packages update.                                                                                                                                                                                                                                                               |

The review used OWASP guidance on [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html),
[REST security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html),
[SSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
and [logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

## Verification

All 213 tests passed locally on December 17, 2026. The suite includes 15 shared
contract tests, 85 API unit tests, 68 integration tests and 45 web tests. Prisma
validation, generation and migration status, build, type checking, ESLint and
Prettier passed. The HTTP smoke test checked security headers, CORS, OpenAPI,
body size limits and a protected redirect. The live test verified ingestion,
WebSocket updates, analytics, scoped reads and key revocation through Next.js.
After dependency updates, `pnpm audit` reported no known vulnerabilities.

The local PostgreSQL database has all eight migrations applied. The integration
runner uses a separate random PostgreSQL schema and Redis prefix. The retention
test runs concurrent batches against test records, verifies pending and recent
payloads survive, checks the detail response and rejects replay after removal.
Other regressions cover registration closure, cross-workspace access, key expiry,
production signatures, exact host restrictions, redaction and security headers.

## Implementation commits

- `a517134` updates test runners and dependency overrides.
- `21dd1b7` adds lifecycle columns and the retention index.
- `1352317` enforces expiration of newly issued API keys.
- `4f01a9e` requires production signatures and restricts delivery hosts.
- `b0bcbac` restricts registration and limits session and HTTP traffic.
- `b793796` coordinates cleanup with replay and updates event details.
- `87fa33e` propagates expiration to delivery activity.

## Remaining work

Hosted CI, a production rollout, external provider calls, load testing and a manual
browser walkthrough were outside the local checks. Audit findings depend on known
advisories. The application still needs deployment-specific ingress limits, egress
firewall rules, trusted proxy configuration, monitoring of retention lag, storage
quotas, backup expiry, queue and metadata lifecycle policies, access auditing,
account recovery and MFA before a public launch. Phase 11 covers testing and
quality assurance.
