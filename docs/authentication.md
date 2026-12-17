# Authentication and tenancy design

## Decision (Phase 1)

Use opaque, revocable database sessions rather than JWTs. Generate 32 random bytes for
each login; persist only SHA-256 token hashes. Sessions expire after seven days with
no sliding renewal. Logout deletes the current session. Multiple devices are allowed.
The API rejects expired sessions immediately. It removes expired rows in batches
when [payload retention](phase-10-verification.md) is configured. Registration
defaults to closed in production. Set `ALLOW_REGISTRATION=true` to open it.

Passwords use Node's asynchronous scrypt (N=131072, r=8, p=1, 16-byte random salt,
64-byte output, 256 MiB maximum memory), with constant-time verification. This avoids
native addon requirements across Windows/WSL and follows the
[OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
Passwords accept 12–128 characters; email is trimmed and lowercased before lookup.
Login errors are identical for unknown accounts and incorrect passwords, including
a dummy hash verification for unknown accounts. Duplicate registration returns 409;
this intentionally reveals registration conflicts and requires review for public use.

## Transport and CSRF

The browser uses `/api/*` on Next.js, rewritten to the fixed, server-only `API_URL`.
Cookies are HttpOnly, SameSite=Lax, Path=/, host-only, and Secure in production (using
the `__Host-` prefix). Production requires HTTPS. No token is stored in browser storage.
All state-changing management requests require an exact `Origin` match to `WEB_ORIGIN` and
the `X-RelayOps-Client: web` header. JSON-only clients plus strict credentialed CORS
prevent cross-origin forms and unauthorized preflights. See the
[OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
GET requests never mutate domain state. Responses for authenticated routes use no-store.

Redis rate limits registration/login to 10 attempts per minute per observed peer IP,
shared across API instances. Session-protected routes share a 600 requests/minute
budget per authenticated user. Redis failure rejects guarded requests with 503. Forwarded
IP headers are not trusted. Behind the Next.js proxy the quota is shared by proxy IP;
configure a trusted ingress and verified client IP policy before public deployment.

## Database and authorization

User email, session token hash, and workspace slug are unique. Membership has a unique
(workspaceId, userId) constraint. Sessions and memberships cascade on user deletion;
memberships cascade on workspace deletion. Deleting users/workspaces is not exposed.
Workspace creation and OWNER membership are one transaction. Slugs include a random
suffix and remain immutable when names change, keeping references stable.

AuthenticationGuard resolves the user from a live session. WorkspaceGuard checks the
authenticated user's membership using the route workspaceId; absent memberships return
404 to avoid exposing workspace existence. OWNER metadata restricts updates (403 for
members). Future resource queries must include workspaceId after this guard, e.g.
`findFirst({ where: { id: resourceId, workspaceId } })`; never query by resource ID alone.
WorkspacesService returns only explicit public fields. The UI is not a security boundary.

## Frontend and deferred features

Server layouts verify the session before rendering protected pages. TanStack Query owns
user/workspace state and clears cached data on logout/session expiration. Selected
workspace is a non-secret in-memory preference, validated against the server membership list.
Forms use React Hook Form and the same Zod input schemas as the API.

No email verification, password reset, OAuth, MFA, invitations, or account deletion is
provided. Do not treat this foundation as a ready public identity service. Add those
recovery/verification controls, audit logging, ingress limits,
and deployment-specific proxy configuration before a public launch.
