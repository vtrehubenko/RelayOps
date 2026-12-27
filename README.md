# RelayOps

[![CI](https://github.com/vtrehubenko/RelayOps/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vtrehubenko/RelayOps/actions/workflows/ci.yml)

**Receive signed webhooks, track each delivery and recover from failed requests.**

An invoice was paid, but the billing service went offline. Did the event arrive? Which request failed? Is it safe to retry? RelayOps keeps the original event, the destination snapshot and the outcome of every attempt together in one workspace.

[Run the demo](docs/demo.md) · [Send a webhook](docs/api.md) · [Explore the architecture](docs/architecture.md) · [Set up development](docs/development.md)

![Northstar Demo workspace showing seven days of synthetic invoice activity, delivery health and recent attempts](docs/images/overview.png)

_Northstar Demo uses synthetic invoices. The dashboard reads delivery results from the local worker and a controlled HTTPS receiver._

## Watch a delivery recover

With Node.js 24.14.1, pnpm 11.25.0, OpenSSL and Docker Compose, follow the [first-run setup](docs/development.md#start-locally) through environment configuration. Leave ports 3001 and 3197 free. From the repository root run

```sh
pnpm infra:up
pnpm build
pnpm demo
```

Sign in at [127.0.0.1:3197](http://127.0.0.1:3197/login) with the temporary credentials printed in your terminal. Open **Deliveries** and press Enter in the terminal. The receiver returns **503 → 429 → 204**. Inspect the three attempts and the matching event. Type `q` and press Enter to remove the temporary data.

[See the full walkthrough and analytics](docs/demo.md). The demo runs locally. No public account, tunnel or external webhook service is required.

## What happens to an event

| Stage       | Behavior                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Receive     | Verify generic HMAC, GitHub or Stripe signatures against the original bytes. Deduplicate sender retries and acknowledge after the database commit. |
| Deliver     | Snapshot active destinations. Publish delivery IDs via a transactional outbox. Retry transient failures with backoff and respect `Retry-After`.    |
| Investigate | Follow live updates, inspect redacted headers, compare attempt timings, cancel pending sends or replay eligible failures as an owner.              |
| Report      | Filter UTC trends by endpoint, inspect HTTP errors and latency percentiles, export CSV or query the read-only API with scoped keys.                |

**Delivery is at least once.** A lost acknowledgement can cause another send. Receivers should persist the delivery ID with their business update. Production requires signed events and an explicit destination allowlist. Payload retention limits how long replay remains possible. [Guarantees and limitations](docs/delivery.md)

## Code and operations

- [Web](apps/web) uses Next.js, React and TanStack Query. [API and worker](apps/api) use NestJS, Prisma, PostgreSQL, Redis and BullMQ. [Shared contracts](packages/shared) use TypeScript and Zod.
- [Architecture and database diagrams](docs/architecture.md) cover isolation, crash recovery, trade-offs and future work. [Integrations](docs/integrations.md) covers provider setup, API keys and Slack alerts.
- [Developer guide](docs/development.md) lists environment settings and commands. [Testing](docs/phase-11-verification.md) covers unit, integration and browser checks. Run `pnpm demo:verify` after building to exercise recovery without an interactive session.
- [Deployment runbook](docs/deployment.md) covers release checks, migrations, monitoring and rollback. Public hosting requires a separate deployment. [Roadmap](docs/ROADMAP.md) tracks implementation status.
