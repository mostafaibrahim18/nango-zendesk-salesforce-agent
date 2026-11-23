# Ticket resolution agent on Nango

An AI agent that reads a Zendesk ticket and its linked Salesforce Case, decides whether the customer's problem is really solved, and if it is, closes the Case and marks the ticket Solved. All access to Zendesk and Salesforce goes through [Nango](https://nango.dev): the agent never holds a provider credential.

![Architecture](assets/architecture.svg)

## What it does

Each of your customers connects their own Zendesk and Salesforce. When one of their tickets changes, the agent evaluates it:

| Conversation | Agent decision | What gets written |
|---|---|---|
| Customer confirms the fix worked | **resolve** | Salesforce Case closed with a resolution comment, then the Zendesk ticket set to Solved with an internal note and the `ai-resolved` tag |
| Customer says it is still broken | **hold** | Nothing. The reason is recorded for a human |
| Support says "fixed", customer hasn't confirmed | **hold** | Nothing |

## How it works

1. **Connect and sync.** Each customer connects Zendesk and Salesforce through Nango's Connect UI. Every connection is tagged with the customer's `organization_id`. Nango syncs tickets (our customized sync, every minute) and Cases (Nango's catalog template) into its records cache.
2. **Webhook.** When synced tickets change, Nango sends a signed webhook. The backend verifies the signature, reads the changed records with a saved cursor, and queues one job per ticket change.
3. **Agent.** For each job, the backend opens a Nango **agent session** scoped to that customer's connections and five tools, and runs the model loop locally. Every tool call passes the **policy gate** before it reaches Nango.
4. **Write back.** If the customer confirmed the fix, the agent updates the Case first, then resolves the ticket.

### Safety by design

- **Five tools, nothing else.** The session allows `get-ticket`, `get-ticket-comments`, `resolve-ticket`, `get-record` and `update-case`. Nango itself refuses anything else, including `delete-record`, `update-record`, `update-ticket` and the raw proxy (see `npm run test:live`).
- **Narrow write tools.** `resolve-ticket` and `update-case` are our own Nango functions: each can only do one thing to one record.
- **Policy gate.** Before any write: the conversation and the live ticket must have been read; only the linked ticket, Case and Account; the Case before the ticket; never twice.
- **Tenant isolation.** A session only reaches the connections tagged with its customer.
- **Crash-safe.** Each successful write is saved immediately; a retry after a crash never repeats it.
- **No loops.** The agent's own update to a ticket does not wake it up again.
- **Idempotent.** The same ticket change delivered twice produces one job.

## Prerequisites

- Node.js 22.13 or newer (tested on Node 24)
- A [Nango](https://app.nango.dev) account (the free plan is enough)
- A Zendesk account (a [free trial](https://www.zendesk.com/register/) works)
- A [Salesforce Developer Edition](https://developer.salesforce.com/signup) org (free)
- An OpenAI API key
- A tunnel so Nango can reach your machine, e.g. [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) (no account needed) or ngrok

## Setup

### 1. Install

```bash
npm install -g nango
cd backend && npm install && cd ..
cd nango-integrations && npm install && cd ..
```

### 2. Nango

1. In the Nango dashboard (dev environment), add two integrations from the catalog using **instant setup** (Nango's managed OAuth apps): **Zendesk** with ID `zendesk`, and **Salesforce** with ID `salesforce`.
2. On the Salesforce integration, enable the catalog sync **cases**.
3. From **Environment Settings**, copy the **API key** and the **webhook signing key**.

### 3. Zendesk

Create a ticket field: **Admin Center → Objects and rules → Tickets → Fields → Add field → Text**, named `Salesforce Case ID`. Note its numeric ID (the last part of the field's URL).

### 4. Configure

```bash
cp .env.example .env
```

Fill in `NANGO_SECRET_KEY`, `NANGO_WEBHOOK_SIGNING_KEY`, `ZENDESK_CASE_ID_FIELD_ID` and `OPENAI_API_KEY`. Then set the CLI key in `nango-integrations/.env`:

```
NANGO_SECRET_KEY_DEV=<your Nango API key>
```

### 5. Deploy the Nango functions

```bash
cd nango-integrations
nango deploy dev zendesk/syncs/tickets.ts
nango deploy dev zendesk/tools/resolve-ticket.ts
nango deploy dev salesforce/tools/update-case.ts
cd ..
```

Deploying file by file never removes functions you enabled from the catalog.

**Promoting to production.** Nango gives every project separate `dev` and `prod` environments, each with its own secret key, integrations, connections and webhook settings. Build and test in `dev`. When it works, add the same two integrations in `prod`, put the prod key in `nango-integrations/.env` as `NANGO_SECRET_KEY_PROD`, and deploy the same files:

```bash
cd nango-integrations
nango deploy prod zendesk/syncs/tickets.ts
nango deploy prod zendesk/tools/resolve-ticket.ts
nango deploy prod salesforce/tools/update-case.ts
cd ..
```

The code is identical in both environments; only the key changes. Point the backend at prod by using the prod key as `NANGO_SECRET_KEY` (and the prod webhook signing key) in a separate deployment.

### 6. Expose the backend

```bash
cloudflared tunnel --url http://localhost:3000
```

Copy the `https://….trycloudflare.com` address, then:

- In Nango, **Environment Settings → Webhooks → Primary URL**: `https://<address>/webhooks/nango`
- In `.env`: `PUBLIC_URL=https://<address>`

### 7. Start and connect

```bash
npm run dev
```

Open <http://localhost:3000/connect.html>, pick **Acme Corp**, and connect Zendesk (your subdomain) and Salesforce.

## Run the demo

1. Keep `npm run dev` running and wait for the first webhook:
   ```
   [webhook] acme: baseline cursor saved, no jobs queued
   ```
   This marks the starting point; tickets that existed before it are not processed.
2. Create the three demo scenarios (Salesforce Accounts and Cases, plus linked Zendesk tickets with conversations):
   ```bash
   npm run seed
   ```
3. Within 2 to 4 minutes the backend logs one decision per ticket:
   ```
   [worker] job 1 (ticket #7): done - held (Customer has not confirmed ...)
   [worker] job 2 (ticket #5): done - resolved | 5 steps, 5 tool calls, 0 blocked
   [worker] job 3 (ticket #6): done - held (Customer reports the loop still occurs ...)
   ```
   About two minutes later, the agent's own update shows up as a change and is skipped:
   ```
   [worker] job 4 (ticket #5): skipped - ticket already solved
   ```
4. See every run, with steps, tokens and duration:
   ```bash
   npm run runs
   ```

To start over, stop the backend and run `npm run reset`. It deletes only the demo data: tickets tagged `nango-demo`, the demo Accounts and their Cases, and the local database.

## Commands

Run from the project root.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the backend (webhook receiver, worker, connect page) |
| `npm run seed` | Creates the three demo scenarios |
| `npm run runs` | Shows all agent runs: outcome, steps, tokens, seconds, reason |
| `npm run reset` | Deletes the demo data and the local database (stop the backend first) |
| `npm test` | 19 offline tests: webhook signatures, idempotency, decisions, crash recovery |
| `npm run test:live` | 6 tests against your Nango account: tool boundary and tenant isolation |
| `npm run diagnose` | Calls the read tools directly and through an agent session, to troubleshoot |

## Project structure

```
nango-integrations/              Code that runs on Nango
  zendesk/syncs/tickets.ts         Catalog sync, customized: every minute, custom fields
  zendesk/tools/resolve-ticket.ts  Narrow write: Solved + internal note + tag
  salesforce/tools/update-case.ts  Narrow write: Case comment + Closed
backend/src/                     Our app
  routes/                          Connect session and Nango webhook endpoints
  pipeline/                        Ingest changes, guards, context, worker
  agent/                           Agent session, model loop, policy gate, prompt
  store/                           SQLite: jobs, cursors, write progress, run audit
  tenancy/                         Demo tenants and their Nango connections
backend/public/connect.html      Page where a customer connects their accounts
scripts/                         seed, reset, runs, diagnose
tests/                           Offline and live tests
assets/                          Architecture diagram
```

## Measured cost

With `gpt-5.4-nano`, measured on the demo scenarios:

| Outcome | Tokens in / out | Cost per ticket |
|---|---|---|
| hold | about 5,100 to 5,400 / 290 | about $0.0014 |
| resolve | about 15,200 / 470 | about $0.0036 |
| skipped by a guard | 0 | $0 |

Switch models with `AGENT_MODEL` in `.env`.

**Nango usage** for a full day of building and testing this project, with the ticket sync running every minute (138 sync runs, 49 tool calls):

| Free plan | Used | % of limit |
|---|---|---|
| Connections | 2 / 10 | 20% |
| Compute time | 0.18 h / 10 h | 2% |
| Data transfer | < 0.01 GB / 10 GB | 0% |

## Limits and production notes

- **Latency of about 2 minutes.** Zendesk's incremental export leaves out the most recent minute, and the sync runs every minute.
- **Nango's records cache is not a database.** Payloads are pruned after 30 days without updates; long-lived state belongs in your own store.
- **Free-plan functions pause every two weeks.** Re-enable them in the dashboard if syncs stop.
- **Writes appear as the user who connected the account.** In production, connect a dedicated integration user.
- **Tenants are hard-coded** (`acme`, `globex`) so the demo runs without a login system. In a real product, the tenant comes from the authenticated session, never from the request or the model.
- **Single process.** The SQLite queue suits one backend instance; use a shared queue for several.
- **No cross-system transaction.** The Case is written before the ticket, and write progress is saved per job, so a retry completes the work without repeating it.
