# RelayOps — Master Project Context & Development Roadmap

## Implementation status (2026-12-27)

- Phase 0: verified. Docker/PostgreSQL/Redis run locally; the original GitHub Actions [CI run](https://github.com/vtrehubenko/RelayOps/actions/runs/48826154050) completed successfully for commit `2620932`.
- Phase 1: implemented and verified, including database integration and browser flows. Requirements: [PHASE_1.md](PHASE_1.md). Design: [authentication.md](authentication.md). Results and remaining limitations: [phase-1-verification.md](phase-1-verification.md).
- Phase 2: implemented and verified. Design and API: [endpoints.md](endpoints.md). Results: [phase-2-verification.md](phase-2-verification.md). Phases 1–2 were pushed through commit `03a6c6b`; [hosted CI](https://github.com/vtrehubenko/RelayOps/actions/runs/49030249885) passed.
- Phase 3: implemented and verified locally. Design: [ingestion.md](ingestion.md). Results and limitations: [phase-3-verification.md](phase-3-verification.md).
- Phase 4: implemented and verified locally. Outbound delivery is opt-in. Design: [delivery.md](delivery.md). Results and limitations: [phase-4-verification.md](phase-4-verification.md).
- Phase 5: implemented and verified locally. See [retry policy and owner actions](delivery.md#retry-policy) and [verification results](phase-5-verification.md).
- Phase 6: implemented and verified locally. See [dashboard metrics, APIs and checks](phase-6-verification.md). Phases 3–6 were pushed through commit `486c441`.
- Phase 7: implemented locally. See [live monitoring and verification](phase-7-verification.md).
- Phase 8: implemented locally. See [analytics, report definitions and verification](phase-8-verification.md).
- Phase 9: implemented locally. See [integration setup](integrations.md) and [verification](phase-9-verification.md).
- Phase 10: implemented. See [production settings, retention and verification](phase-10-verification.md). Phases 7–10 and the pnpm installation fix were pushed through `2a10f99`. [Hosted CI](https://github.com/vtrehubenko/RelayOps/actions/runs/50040376622) passed.
- Phase 11: implemented and pushed through `1781752`. See [test coverage](phase-11-verification.md) and [hosted CI](https://github.com/vtrehubenko/RelayOps/actions/runs/52102215011).
- Phase 12: release tooling and monitoring implemented. The [deployment guide](deployment.md) covers the isolated demo and production setup. Public deployment remains pending explicit approval and hosting configuration.
- Phase 13: implemented and verified locally. See the [portfolio README](../README.md), [architecture and database diagrams](architecture.md), [API reference](api.md) and [interactive invoice demo](demo.md). The demo runs on loopback with synthetic data. Public hosting remains pending.
- Phase 14 is optional and has not started. Further implementation requires a separate assignment.

The original current-task instruction at the end of this roadmap predates the separate Phase 1 assignment.

## 1. Project vision

RelayOps is a developer-oriented SaaS platform for reliable webhook
delivery, monitoring, debugging, and event management.

Tagline: Reliable webhooks. Complete visibility.

The platform allows developers and technical support teams to receive,
inspect, forward, monitor, and replay webhook events from external
services.

The goal is to build a realistic, production-oriented portfolio project
that demonstrates strong frontend, backend, system design, testing,
and DevOps skills.

This must be a functioning product, not a dashboard with mock data.

All application interfaces, source code, documentation, and commit
messages must be written in English.

## 2. Target audience

- Software developers
- Integration engineers
- Technical support engineers
- Customer success developers
- SaaS companies
- Small engineering teams

## 3. Technology stack

Frontend:

- Next.js App Router
- React
- TypeScript
- Tailwind CSS
- TanStack Query
- React Hook Form
- Zod
- Recharts

Backend:

- NestJS
- TypeScript
- PostgreSQL
- Prisma ORM
- Redis
- BullMQ
- WebSockets
- Swagger / OpenAPI

Infrastructure:

- pnpm workspaces
- Docker and Docker Compose
- GitHub Actions
- ESLint
- Prettier
- Automated testing

Additional technologies should only be introduced when justified by
actual project requirements.

## 4. Current project status

Phase 0 has already been implemented.

Repository location: D:\RelayOps

Existing functionality:

- pnpm monorepo
- Next.js frontend
- NestJS backend
- Shared TypeScript contracts
- Prisma configuration
- PostgreSQL and Redis Docker Compose configuration
- BullMQ configuration
- Health endpoint
- Swagger documentation
- Testing infrastructure
- GitHub Actions CI
- Project documentation
- AGENTS.md

Before starting further development, inspect the existing repository,
README.md, AGENTS.md, and architecture documentation.

Do not recreate the existing project foundation.

Verify the current implementation rather than assuming that every
previously reported check remains valid.

## 5. High-level architecture

External services
|
v
Webhook ingestion API
|
v
Event validation and persistence
|
v
Redis / BullMQ
|
v
Delivery worker
|
v
Customer destination endpoint

PostgreSQL stores persistent application data and delivery history.

Redis supports background job processing.

The frontend communicates with the backend through REST APIs and
receives live delivery updates through WebSockets.

The backend is the source of truth for business logic, authorization,
data access, and delivery state.

Start with a modular monolith and a separately runnable background
worker. Avoid unnecessary microservices.

## 6. Development roadmap

### Phase 0 — Project initialization

Status: Implemented and verified (local infrastructure and original GitHub Actions run).

- Monorepo configuration
- Frontend and backend initialization
- Database and Redis configuration
- Shared contracts
- Development tooling
- Testing infrastructure
- CI pipeline
- Documentation

Validate Docker, PostgreSQL, Redis, and GitHub Actions before marking
this phase fully complete.

### Phase 1 — Authentication and multi-tenancy

Implement:

- User registration
- Login and logout
- Secure password hashing
- Session management
- Protected frontend routes
- Backend authentication guards
- Current user endpoint
- Workspaces
- Workspace membership
- Owner and member roles
- Workspace creation and switching
- Database migrations
- Authentication integration tests

Initial database entities:

- User
- Session
- Workspace
- WorkspaceMember

Every workspace-owned resource must be isolated by tenant.
Authorization must be enforced on the backend, not only in the UI.

Document the authentication and session architecture before implementing it.

Acceptance criteria:

A user can register, log in, create a workspace, and access its
resources. Users cannot access other workspaces without permission.

### Phase 2 — Webhook endpoints and destinations

Status: implemented and verified locally. Public ingestion remains Phase 3.

Implement:

- Webhook endpoint creation
- Unique public ingestion URLs
- Endpoint management
- Endpoint activation and deactivation
- Signing secret configuration
- Destination URL management
- Endpoint and destination ownership
- Input validation
- Endpoint API documentation

Database entities:

- WebhookEndpoint
- Destination

A webhook endpoint represents an incoming event source.
A destination represents an outgoing delivery target.

Acceptance criteria:

An authenticated user can create a webhook endpoint, configure a
destination, and obtain an ingestion URL associated with the workspace.

### Phase 3 — Webhook ingestion

Status: implemented and verified locally. Phase 4 adds opt-in outbound delivery.

Implement:

- Public webhook ingestion endpoint
- JSON and raw body handling
- Request body size limits
- Header capture with sensitive data redaction
- Optional signature verification
- Event persistence
- Idempotency handling
- Ingestion rate limiting
- Event history
- Event details
- Structured error responses

Database entities:

- WebhookEvent

An event must be durably stored before successful acknowledgement.
Design a reliable mechanism for scheduling its delivery.

Acceptance criteria:

External services can submit webhook events to RelayOps.
Events are stored, associated with the correct workspace, and visible
in the application.

Duplicate requests are handled according to the documented
idempotency policy.

### Phase 4 — Event delivery and background processing

Status: implemented and verified locally. Phase 5 adds automatic retries and replay.

Implement:

- BullMQ delivery queue
- Background delivery worker
- HTTP request forwarding
- Configurable request timeout
- Delivery attempt history
- HTTP response status logging
- Response time measurement
- Delivery state transitions
- Graceful worker shutdown
- Retryable and non-retryable error classification

Database entities:

- Delivery
- DeliveryAttempt

Delivery statuses:

- PENDING
- PROCESSING
- SUCCEEDED
- FAILED
- RETRY_SCHEDULED
- DEAD_LETTERED

Prevent lost events between database persistence and queue scheduling.
Evaluate an outbox pattern or another documented reliable mechanism.

Treat webhook delivery as at-least-once delivery.
Do not claim exactly-once delivery guarantees.

Acceptance criteria:

A stored event is delivered asynchronously to its configured
destination, and every delivery attempt is recorded.

### Phase 5 — Retry mechanisms and reliability

Status: implemented and verified locally. Failed events are accessible in the existing event history.

Implement:

- Automatic retries
- Exponential backoff with jitter
- Configurable maximum attempts
- Retry-After handling where applicable
- Dead-letter handling
- Failed event inspection
- Manual delivery replay
- Queue concurrency limits
- Duplicate job protection
- Worker recovery
- Delivery cancellation rules

Document the retry policy and which errors are considered retryable.

Acceptance criteria:

A temporarily unavailable destination can recover automatically.
Permanently failed deliveries remain available for investigation
and authorized manual replay.

### Phase 6 — Core frontend dashboard

Status: implemented locally. The dashboard reads workspace snapshots refreshed by Phase 7 notifications.

Build a professional, responsive B2B SaaS interface.

Pages:

- Landing page
- Login
- Registration
- Dashboard overview
- Workspaces
- Webhook endpoints
- Endpoint details
- Destinations
- Event history
- Event details
- Delivery attempts
- Failed deliveries
- Settings

Dashboard metrics:

- Total received events
- Successful deliveries
- Failed deliveries
- Delivery success rate
- Average response time
- Active endpoints
- Pending jobs

Frontend requirements:

- Loading states
- Empty states
- Error states
- Pagination
- Search
- Filtering
- Sorting
- Form validation
- Accessible components
- Responsive layouts
- Consistent design system
- Dark and light themes

Do not use hardcoded business metrics.
Display actual data from the backend.

Implement basic functional UI during earlier phases.
Use this phase to complete and polish the overall experience.

### Phase 7 — Real-time monitoring

Status: implemented locally. See [verification and limitations](phase-7-verification.md).

Implement:

- Authenticated WebSocket connections
- Workspace-scoped event subscriptions
- Incoming event notifications
- Live delivery status updates
- Real-time dashboard updates
- Connection state indicators
- Reconnection handling

Acceptance criteria:

A newly received event and subsequent delivery attempts become
visible in the interface without requiring a manual page refresh.

Users only receive updates belonging to authorized workspaces.

### Phase 8 — Analytics and reporting

Status: implemented locally. See [verification and limitations](phase-8-verification.md).

Implement:

- Event volume over time
- Delivery success rate over time
- Failure rate by endpoint
- Average and percentile response times
- Most frequent HTTP errors
- Date range filtering
- Endpoint filtering
- Historical delivery trends

Perform aggregations on the backend.
Use appropriate database indexes and avoid inefficient queries.

### Phase 9 — Integrations and notifications

Status: implemented locally with workspace-scoped read keys, provider signatures,
in-app alerts and optional Slack notifications.

Implement:

- API keys with scoped permissions
- API key revocation
- Github webhook integration example
- Stripe webhook integration example
- Generic webhook integration
- Failed delivery notifications
- Notification preferences
- Email or Slack notifications where appropriate
- Integration documentation

Store sensitive credentials securely and never expose them in logs.

External services must be optional.
The core platform must work without paid third-party integrations.

### Phase 10 — Security and production hardening

Perform a security-focused review of the entire application.

Address:

- Authentication and authorization
- Tenant isolation
- Secure cookie configuration
- CSRF and CORS configuration
- Webhook signature verification
- API key storage
- Input validation
- SQL injection prevention
- SSRF prevention for outgoing requests
- Rate limiting
- Secret management
- Sensitive header redaction
- Payload retention policies
- Resource and request size limits
- Dependency vulnerabilities

Security requirements must be applied throughout the project,
not postponed until this phase.

Before enabling arbitrary destination URLs, implement appropriate
outbound request restrictions, including protection against internal
network access and unsafe redirects.

Do not expose an unsecured public webhook forwarding service.

### Phase 11 — Testing and quality assurance

Implement or complete:

- Unit tests
- Backend integration tests
- End-to-end tests
- Authentication tests
- Workspace isolation tests
- Webhook ingestion tests
- Queue and retry tests
- Signature verification tests
- Security regression tests
- Frontend component tests
- Critical user flow tests

Test realistic failure scenarios:

- Destination returns HTTP 500
- Destination returns HTTP 429
- Destination times out
- Duplicate webhook received
- Invalid signature
- Redis interruption
- Worker restart
- Unauthorized workspace access

Avoid tests that merely confirm mocked implementations.
Prioritize meaningful business behavior and failure conditions.

### Phase 12 — Deployment and observability

Implement:

- Production Dockerfiles
- Environment-specific configuration
- Database migration strategy
- CI/CD pipeline
- Health and readiness endpoints
- Structured logging
- Operational monitoring
- Graceful shutdown
- Database backup and recovery documentation
- Deployment documentation
- Public demonstration environment

Choose hosting infrastructure based on reliability, cost,
and compatibility with background workers and Redis.

Do not deploy the project without explicit approval.

### Phase 13 — Portfolio presentation

Prepare:

- Professional GitHub README
- Architecture diagrams
- Database schema diagram
- Screenshots
- API documentation
- Live demonstration
- Example integration walkthrough
- Technical design decisions
- Trade-off documentation
- Known limitations
- Future improvements

Create a realistic demonstration scenario:

1. Create a workspace.
2. Create a webhook endpoint.
3. Configure a test destination.
4. Send a test webhook.
5. Inspect the event payload.
6. Simulate a destination failure.
7. Observe automatic retries.
8. Restore the destination.
9. Observe successful delivery.
10. Inspect analytics and delivery history.

Provide a controlled demo destination that can simulate different
HTTP responses without accessing arbitrary external systems.

Clearly label demonstration data.

### Phase 14 — Optional AI features

Only implement after the core platform is stable.

Potential functionality:

- AI-assisted error diagnostics
- Explanation of failed deliveries
- Suggested troubleshooting steps
- Event payload summaries
- Integration configuration assistance

AI-generated recommendations must be clearly distinguished from
verified system information.

Do not transmit sensitive webhook data to AI providers without
appropriate redaction and user consent.

AI features are not required for the initial product release.

## 7. Engineering principles

- Keep the architecture modular and maintainable.
- Follow separation of concerns.
- Use strict TypeScript.
- Avoid any unless explicitly justified.
- Keep shared contracts independent of framework-specific code.
- Prefer readable implementations over clever abstractions.
- Avoid premature optimization.
- Avoid unnecessary dependencies.
- Do not introduce microservices without a demonstrated need.
- Never expose or hardcode secrets.
- Authenticate and authorize sensitive operations on the backend.
- Document important architectural decisions.
- Test critical functionality during its implementation.
- Keep the application runnable after each completed phase.

## 8. Git instructions

- Create atomic commits after meaningful stages of implementation.
- Follow Conventional Commits.
- Run relevant checks before committing.
- Use the existing Git user.name and user.email.
- Do not modify the existing Git identity.
- Do not append Co-authored-by trailers.
- Do not add Codex, OpenAI, or other AI agents as commit co-authors.
- Verify commit author metadata and messages after committing.
- Never commit secrets, credentials, or generated artifacts.
- Do not rewrite existing Git history.
- Do not modify unrelated files.
- Do not push without explicit permission.
- Preserve these instructions in AGENTS.md.

## 9. Development workflow

For every assigned phase:

1. Inspect the existing codebase.
2. Review the project documentation.
3. Identify dependencies and architectural risks.
4. Prepare a concise implementation plan.
5. Implement the assigned scope.
6. Create or update tests.
7. Run builds, linting, type checking, and relevant tests.
8. Fix discovered issues.
9. Update the documentation.
10. Create meaningful Git commits.
11. Provide a completion report.

Each completion report must include:

- Implemented functionality
- Architecture decisions
- Modified files
- Database changes
- API endpoints
- Testing and verification results
- Created commits
- Known limitations
- Required manual actions
- Recommended next phase

Never claim that unexecuted tests have passed.

## 10. Scope control

This document describes the complete long-term product roadmap.

Do not implement all phases automatically.

Only work on the phase explicitly assigned by the project owner.

If a requested phase depends on unfinished infrastructure or missing
prerequisites, report the issue and resolve authorized blockers.

Do not introduce unrelated features or redesign existing architecture
without a technical justification.

Keep ROADMAP.md updated with the actual implementation status.

## Current task

Inspect the existing RelayOps repository.

Save this roadmap as docs/ROADMAP.md.
Verify the current Phase 0 status and identify remaining prerequisites.

Do not start Phase 1 until explicitly instructed.
