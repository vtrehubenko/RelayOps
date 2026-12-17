# Webhook endpoint and destination design

Phase 2 introduced configuration; Phase 3 now accepts events at `POST /ingest/:publicId`
for active endpoints. See [ingestion.md](ingestion.md) for payloads, signatures, limits,
and idempotency. Phase 4 adds opt-in HTTP delivery and a separate worker; see
[delivery.md](delivery.md). Configuration writes do not send probes or follow redirects.

## Ownership and lifecycle

Each endpoint belongs to a workspace; each destination belongs to exactly one endpoint.
A composite foreign key `(workspaceId, endpointId)` prevents cross-workspace attachment,
including writes outside the API. Workspace deletion cascades to its endpoints and
destinations unless retained events prevent endpoint deletion. Owners create and edit configuration, members may read it. Every query is
scoped by workspace, and destination queries also include the parent endpoint ID.

Endpoint public IDs contain 24 cryptographically random bytes and have a unique database
constraint. Renaming or toggling activation preserves the ingestion URL. Public IDs are
unguessable identifiers, not a replacement for signature verification. Configuration is
deactivated rather than deleted, preserving stable references for future event history.

## Signing secrets

The provider is fixed at creation. Existing endpoints use `GENERIC`. A generic
signing secret is optional and can be removed with `null` only outside production.
Production requires a signing secret for every provider. GitHub and Stripe always require
a secret. A replacement is accepted for all providers. Omission preserves the current
secret. The API exposes only `hasSigningSecret` and the provider name.
See [provider signatures and examples](integrations.md).

Secrets are encrypted using Node's AES-256-GCM, with a fresh 12-byte nonce and 16-byte
authentication tag. Additional authenticated data binds ciphertext to the workspace and
endpoint. A versioned envelope supports future migration. See [Node crypto](https://nodejs.org/api/crypto.html).
`SECRETS_ENCRYPTION_KEY` is a server-only 32-byte key encoded as 64 hex characters. It is
required in production and optional elsewhere. Attempts to store a secret without a key fail
with 503. There is no default key. Back up the key separately from the database. Changing
it requires explicit re-encryption of existing secrets; automated key rotation is deferred.

## Destination restrictions

Only public HTTPS destinations on port 443 are accepted. Embedded credentials, fragments,
local hostnames, and private/reserved IP addresses are rejected. Saving a URL resolves all
addresses and rejects mixed public/private answers or resolution failures. It does not
make an HTTP request to the destination. URL query strings are configuration, visible to
workspace members; do not put credentials in them.

Production also requires an exact match in `DELIVERY_ALLOWED_HOSTS` before DNS
lookup on save and on delivery. An empty production list denies all hosts.
In development and tests the host list is enforced when nonempty.

DNS can change after saving. The Phase 4 worker resolves and validates again immediately
before delivery, pins the validated IP while preserving TLS hostname verification, rejects
redirects, and bounds response headers and total request time. Deployment still requires
network egress controls as defense in depth. These requirements
follow the [OWASP SSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

## API

All routes require a live session and workspace membership. Mutations require OWNER and
the existing Origin/custom-header CSRF checks. Invalid input returns 400, unauthenticated
requests 401, member writes 403, and missing or inaccessible resources 404.

| Method      | Path                                                                         | Purpose                    |
| ----------- | ---------------------------------------------------------------------------- | -------------------------- |
| GET / POST  | `/workspaces/:workspaceId/endpoints`                                         | List / create endpoints    |
| GET / PATCH | `/workspaces/:workspaceId/endpoints/:endpointId`                             | Read / update endpoint     |
| GET / POST  | `/workspaces/:workspaceId/endpoints/:endpointId/destinations`                | List / create destinations |
| GET / PATCH | `/workspaces/:workspaceId/endpoints/:endpointId/destinations/:destinationId` | Read / update destination  |

`WEBHOOK_INGESTION_ORIGIN` defines the ingestion URL origin, defaults to
`http://localhost:3001`, and must use HTTPS in production. It is independent of the web
UI origin and must point to a publicly reachable API before ingestion is exposed externally.
