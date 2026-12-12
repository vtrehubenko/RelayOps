# RelayOps — Phase 1: Authentication & Multi-Tenancy

Continue developing the existing RelayOps project located at D:\RelayOps.

## Objective

Implement a complete authentication and multi-tenant workspace foundation for RelayOps.

This phase must establish the user identity, authorization, and workspace ownership model required for future webhook management functionality.

## 1. Review the existing project

Before making changes:

- Read AGENTS.md.
- Read README.md and docs/architecture.md.
- Read docs/ROADMAP.md if available.
- Inspect the existing frontend, backend, shared packages, and Prisma configuration.
- Review existing Git commits.
- Verify the current development environment.
- Check whether PostgreSQL and Redis containers are available.

Preserve the existing architecture and working functionality.

If infrastructure is unavailable, continue with implementation and available checks, but explicitly report any unverified functionality.

## 2. Database architecture

Implement the following Prisma models:

User:

- id
- email
- passwordHash
- name
- createdAt
- updatedAt

Session:

- id
- userId
- tokenHash
- expiresAt
- createdAt

Workspace:

- id
- name
- slug
- createdAt
- updatedAt

WorkspaceMember:

- id
- workspaceId
- userId
- role
- createdAt

Workspace roles:

- OWNER
- MEMBER

Requirements:

- Use appropriate relations and foreign keys.
- Add unique constraints and database indexes.
- Normalize email addresses consistently.
- Enforce unique workspace membership.
- Define appropriate deletion behavior.
- Use database transactions where necessary.
- Generate the initial Prisma migration.
- Never store plaintext passwords or session tokens.

Document the database design and explain important decisions.

## 3. Backend authentication

Create a modular NestJS authentication system.

Implement:

- User registration
- User login
- User logout
- Current user retrieval
- Secure password hashing
- Expiring sessions
- Session validation and revocation
- Authentication guards
- Request validation
- Consistent error responses
- Authentication rate limiting

Prefer opaque session tokens stored in secure HTTP-only cookies, with token hashes persisted in the database.

Document the session architecture and implement appropriate CSRF protection, cookie attributes, and CORS configuration.

Create the following API endpoints:

POST /auth/register
POST /auth/login
POST /auth/logout
GET /auth/me

Requirements:

- Never return password hashes or private session information.
- Prevent unauthorized access to protected routes.
- Avoid exposing whether an account exists through login errors.
- Ensure expired and revoked sessions cannot be reused.
- Add Swagger documentation.
- Do not implement custom cryptographic algorithms.

## 4. Workspace management

Implement:

- Workspace creation
- Workspace listing
- Workspace details
- Workspace name editing
- Workspace membership validation
- Role-based authorization

Create the following API endpoints:

POST /workspaces
GET /workspaces
GET /workspaces/:workspaceId
PATCH /workspaces/:workspaceId

When a user creates a workspace, automatically create an OWNER membership within the same database transaction.

Only authorized members may access workspace resources.

Only owners may modify workspace settings.

Do not implement invitations or advanced team management yet.

## 5. Multi-tenant architecture

Establish reusable authorization patterns for future workspace-owned resources.

Requirements:

- Enforce workspace isolation on the backend.
- Never trust a workspace ID supplied by the frontend without validating membership.
- Prevent users from accessing resources belonging to other workspaces.
- Establish reusable workspace authorization guards or services.
- Avoid unnecessary abstractions.
- Document how future webhook endpoints, events, and deliveries will be scoped to workspaces.

## 6. Frontend authentication

Replace the existing placeholder interface with a functional application foundation.

Implement the following routes:

/
/login
/register
/onboarding
/dashboard
/settings

Implement:

- Registration form
- Login form
- Logout functionality
- Protected application layout
- Current user session handling
- Workspace creation form
- Workspace switcher
- User profile dropdown
- Loading states
- Error states
- Form validation
- Session expiration handling

Use:

- React Hook Form
- Zod
- TanStack Query
- Tailwind CSS

Preserve the existing shared TypeScript contracts and extend them where appropriate.

Do not duplicate backend authorization logic in the frontend.

Use a same-origin API proxy if appropriate for the existing architecture to simplify secure cookie-based authentication.

## 7. UI and design direction

Create an original, professional developer-oriented SaaS interface.

The application should feel like a modern developer tool rather than a generic portfolio template.

Visual direction:

- Clean and minimal
- Neutral color palette
- Graphite and slate tones
- Subtle indigo accents
- Clear typography
- Consistent spacing
- Responsive sidebar layout
- Accessible form components
- Professional loading and empty states

Create a reusable application layout containing:

- RelayOps branding
- Workspace selector
- Dashboard navigation
- User profile
- Settings navigation
- Main content area

Future navigation items may be displayed as clearly disabled or marked as coming soon.

Do not implement fake dashboard analytics or hardcoded business statistics.

## 8. Testing

Add meaningful tests covering:

Authentication:

- Successful registration
- Duplicate email handling
- Successful login
- Invalid credentials
- Logout
- Expired sessions
- Unauthorized requests

Workspace management:

- Successful workspace creation
- Automatic owner membership
- Workspace listing
- Workspace access by authorized members
- Rejection of unauthorized access
- Owner-only settings updates
- Cross-tenant isolation

Frontend:

- Form validation
- Authentication flow
- Protected route behavior
- Workspace creation
- Workspace switching

Prioritize real behavior and database integration tests over superficial mock-based tests.

## 9. Git instructions

- Create atomic commits after meaningful implementation stages.
- Follow Conventional Commits.
- Run relevant checks before committing.
- Use the existing Git user.name and user.email.
- Do not modify the existing Git identity.
- Do not add Co-authored-by trailers.
- Do not add Codex, OpenAI, or other AI agents as commit co-authors.
- Verify commit author metadata and commit messages.
- Never commit secrets, credentials, or generated artifacts.
- Do not rewrite existing Git history.
- Do not push without explicit permission.
- Follow the existing AGENTS.md instructions.

Suggested commit structure:

feat: add user and workspace database models
feat: implement session-based authentication
feat: implement workspace management and authorization
feat: build authentication pages
feat: create protected dashboard layout
test: cover authentication and tenant isolation
docs: document authentication and workspace architecture

Adjust the commit structure to reflect the actual implementation.

## 10. Scope limitations

Do not implement:

- Webhook ingestion
- Webhook endpoints
- Event delivery
- Retry mechanisms
- Analytics
- WebSocket monitoring
- AI features
- Billing
- OAuth integrations
- Email verification
- Password recovery
- Workspace invitations

Document deferred authentication features and their implications for a future public production deployment.

Focus exclusively on establishing a reliable authentication and workspace foundation.

## 11. Definition of done

The following user flow must work:

1. A new user opens RelayOps.
2. The user registers an account.
3. The user is authenticated.
4. The user creates their first workspace.
5. The user enters the protected dashboard.
6. The user creates or switches to another workspace.
7. The user logs out.
8. The user logs in again and accesses their existing workspaces.
9. Another user cannot access those workspaces without authorization.

Additionally:

- Database migrations work.
- Authentication and authorization tests pass.
- Existing health and Swagger endpoints remain functional.
- Build, lint, formatting, and typecheck pass.
- Documentation is updated.
- Changes are committed.
- The Git working tree is clean.

## 12. Final report

After completing the implementation, provide:

1. Implemented functionality.
2. Architecture decisions and reasoning.
3. Database schema changes.
4. New API endpoints.
5. Frontend routes and components.
6. Security measures.
7. Testing and verification results.
8. Created Git commits.
9. Required manual actions.
10. Known limitations.
11. Recommended next development phase.

Update ROADMAP.md with the actual completion status.

Do not claim that unexecuted tests have passed.

Start by inspecting the repository, prepare a concise implementation plan, and proceed with Phase 1.
