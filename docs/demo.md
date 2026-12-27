# Follow an invoice through an outage

**Local demonstration with synthetic data.** Northstar's billing service is temporarily unavailable. The sender already received a 202 response. Use RelayOps to find the accepted payload and verify whether the ledger eventually received it.

## Start a session

Use Node.js 24.14.1, pnpm 11.25.0, OpenSSL and a local development database with permission to create schemas. Complete [installation and environment configuration](development.md#start-locally). Keep the default local API rewrite. Stop development servers using ports 3001 or 3197.

```sh
pnpm infra:up
pnpm build
pnpm demo
```

With Docker Desktop and WSL, you can run `docker compose up -d --wait` from PowerShell in the repository instead of `pnpm infra:up`. Run the remaining commands in Ubuntu. A current build can be reused.

Wait for the login prompt and open [the local web app](http://127.0.0.1:3197/login) using the exact address shown. Sign in with the email and random temporary password in your terminal. Keep the terminal open and keep those credentials private.

## Walkthrough

The runner performs steps 1–4 through the regular HTTP API. The terminal controls when the outage starts.

1. **Create a workspace.** Registration and onboarding create the **Northstar Demo** workspace with a temporary owner.
2. **Create an endpoint.** Open **Endpoints** and find **Invoice payments**, a Generic endpoint with an ephemeral signing secret.
3. **Configure a destination.** Under **Destinations**, find **Billing ledger**. Its alias `https://receiver.example.com/invoices` is available only in the demo. The runner also checks that a different path returns 400.
4. **Send a webhook.** The runner signs an `invoice.paid` event for USD 149.00, posts it to the ingestion URL and verifies the 202 receipt. A separate invalid example returns 422 from the receiver so you can compare a permanent failure.
5. **Inspect the payload.** Open the paid event link printed in the terminal. Look for signature verification, `demo: true`, an invoice ID, amount in cents and `scenario: "paid"`. The receiver returned 204 on the first attempt.
6. **Simulate an outage.** Open **Deliveries**. Press Enter in the terminal once to send another signed invoice with `scenario: "outage"`. The first attempt receives 503.
7. **Watch automatic retries.** Expand the latest **Billing ledger** row. The second attempt receives 429. Both failures request a delay of at least three seconds. The worker schedules retries without manual replay.
8. **Restore service.** The receiver automatically recovers after the second failure for this delivery ID. Leave the worker running.
9. **Confirm success.** Attempt three receives 204 and the delivery becomes **SUCCEEDED**. Use **Refresh attempts** if necessary. Compare the earlier 422 under **Failed deliveries**.
10. **Inspect analytics.** Select **Analytics → 7 days**. Compare the current day's two successful deliveries and one failure to its five HTTP attempts. Transient errors count toward HTTP statistics even when the final outcome is successful.

Press Enter again for another outage. To stop, type `q` and press Enter at the prompt. Normal shutdown stops the local servers and removes this run's PostgreSQL schema and Redis keys. Force-killing the parent can leave temporary data behind.

## What to look for

![Three attempts for one synthetic invoice in reverse order, ending in HTTP 204](images/history.png)

The three attempts belong to one delivery. The receiver uses its stable idempotency key to track progress through the outage.

![Seven days of demo events, endpoint failures, response percentiles and HTTP errors](images/analytics.png)

The runner sends 39 additional signed invoices through the same pipeline and shifts their completed records across the six preceding days. The screenshot shows one outage run with **42 events, 38 successes, 4 permanent failures and 44 HTTP responses**. Times and IDs vary. Local response times are illustrative and should not be used as performance benchmarks.

## Isolation and verification

The [runner](../scripts/demo.mjs) uses a fresh test schema, Redis prefix, encryption key and session. The [test-only Nest entry point](../apps/api/test/demo-server.ts) hosts the worker alongside the API and accepts one exact alias. It pins HTTPS to a temporary loopback receiver with a process-local certificate. No external delivery, DNS lookup for the alias or Slack connection is needed. Production uses its own [destination policy](endpoints.md). The [hosted demo configuration](deployment.md#account-setup-and-demo) keeps outbound delivery disabled.

| Command after build     | Result                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm demo:verify`      | Runs the scenario once, checks the original bytes, verified signature, target restrictions, attempt status codes and analytics, then exits. |
| `pnpm demo:screenshots` | Also signs in through Playwright and replaces the three PNG files under `docs/images`. Requires Chromium and its system libraries.          |

To send your own signed events in a development workspace, use the [Node.js example](api.md#send-an-invoice-twice).
