# SignalGraph

**From signal to context. From context to action.**

SignalGraph connects external operational signals (monitoring, IoT, CI, scanners) to
organizational context and turns them into accountable work — inside Atlassian. Built on
**Forge** for the *Codegeist 2026: Apps for Software Teams* challenge.

It is **not** a monitoring system or a Jira Service Management replacement. It is an
evidence-linked incident workflow: authenticate a signal → deduplicate and correlate it →
file/route a Jira incident → investigate with provenance-linked evidence → approve a linked
remediation.

---

## What it does

1. **Signed intake** — a Forge web trigger verifies HMAC-SHA256 over a canonical byte
   contract, enforces timestamp skew, and deduplicates by event ID + payload hash. It returns
   `202` only after a durable write.
2. **Correlate** — normalises with Zod, derives a fingerprint (source + asset + environment +
   signal class), and counts *distinct* observations. Exact retries are never double-counted.
3. **Route to Jira** — creates/updates a single incident per fingerprint, with routing
   (explicit mapping → catalog → triage) and a label marker for reconciliation. Unknown assets
   go to triage with **no guessed owner**.
4. **Investigate** — an **Operations dashboard** (KPI tiles + incident table) and an
   **Incident Explorer** (React Flow context graph with per-node provenance, evidence, timeline).
5. **Approve + execute** — an immutable (SHA-256) proposal, re-checked and atomically consumed,
   creates a **linked** Jira remediation issue. Replays never duplicate.
6. **Rovo agent** — *SignalGraph Ops Analyst* cites evidence via a `get-incident-context` action
   and proposes actions for **human** approval (it never writes).

---

## Golden demo

1. Open **Apps → SignalGraph** (Operations dashboard).
2. Click **Send outage event** → an incident appears.
3. Click **Send 5 duplicate observations** → the same incident's count rises (one incident, N counted).
4. Open the incident in Jira → **SignalGraph Explorer**: context graph (service → owner →
   incident → runbook → release) with provenance; runbook evidence from Confluence.
5. **Propose remediation** → **Approve** → a linked remediation issue is created.
6. **Send recovery** → incident becomes `recovered` (a later stale "open" does not reopen it).

### Planned flagship demo: water utility

The next product demo is a fictional water utility using automated tenant water meters. Its monitored flow is **meter → communications gateway → ingestion API → readings store → consumption calculation → billing → invoice delivery → payment/tenant ledger**. A synthetic meter-cohort outage should show stale readings, where the data flow first failed, which billing run and number of accounts may be affected, and the teams who own each step. Simulate payment-processor trouble separately so the graph does not imply that missing meter data proves a payment failure or tenant non-payment. This scenario and the full-page graph are planned work, not features in the current build.

---

## Architecture

SignalGraph has two deliberately separated parts. The Jira app is the control plane and source of truth. The optional Docker gateway is a customer-operated collector for teams that want SignalGraph to run its own scheduled checks. The product direction is to connect existing monitoring and security tools without requiring this gateway, but provider-specific adapters are **not currently shipped**. Today the Forge intake accepts normalized SignalGraph events under its internal `X-SG-*` signing contract; do not send unmodified vendor webhooks to it.

| Layer | Implementation |
|---|---|
| UI | Jira global page (UI Kit) dashboard; current Custom UI (React Flow) issue-panel graph; planned dedicated full-page incident workspace |
| Runtime | Forge functions (Node 24), resolvers, web triggers |
| Queue/processing | Forge web trigger persists an inbox record, then does best-effort synchronous processing; durable asynchronous retries remain a production-hardening item |
| Storage | Forge KVS (`@forge/kvs`) with index keys (`src/lib/repo.js`) |
| Integrations | Jira REST v3, Confluence REST v2 (`@forge/api`) |
| AI | Native `rovo:agent` + `action` (no model API key) |
| Optional monitoring | `external/gateway`: Docker Compose service with HTTP health, npm dependency-version, and basic web-hygiene checks; signs outbound events and holds no Jira/Rovo credentials |

The gateway is not required to install or use the Jira app. Once provider adapters are implemented, prefer connecting existing uptime, CI, dependency, and security tools as event sources. Run the gateway only when its built-in check set is useful; this avoids adding another service and deployment to every customer stack.

### Planned incident presentation: graph + detail drawer

The current graph sits inside Jira's constrained issue panel and uses fixed node positions. The planned experience keeps that panel as a concise incident summary and **Open full incident** link, with investigation in a dedicated Jira app page. The full view should fit an automatically arranged service/data-flow graph to the viewport and let responders click a node to inspect its last checks/events, source and timestamp, owner/runbook, and safe response details.

Each node should display a text-and-icon status plus freshness: healthy, degraded, down, stale, impacted (inferred), or unknown. This node health is separate from the incident’s `open`/`recovered` lifecycle. Show an HTTP status such as `503` only when an actual HTTP check returned it; devices can show heartbeat/readings age, billing can show run/rejection counts, and payments can show authorized payment/settlement outcomes. Graph edges must distinguish observed signals, configured dependencies, and inferred downstream impact, with provenance and last verification. Redact credentials, raw logs, tenant personal data, and payment details. Provide zoom-to-fit, affected-path focus, and an accessible list/table view.

### Integrations-first onboarding (planned)

The Jira admin page should list supported integrations and offer a guided setup for each source. Initial templates should prioritize **Prometheus Alertmanager** and **Grafana** webhook alerts, then **Uptime Kuma** notifications and **GitHub** CI/security events. Prometheus and Grafana support configurable webhook payloads; GitHub signs webhook payloads with HMAC-SHA256. Uptime Kuma is an MIT-licensed self-hosted uptime monitor with many notification integrations. The exact one-click setup and current free-tier limits vary by product and should be confirmed in that product's documentation before advertising them.

All integrations should normalize into SignalGraph's common event contract before correlation. Vendor signatures and payloads are not interchangeable with SignalGraph's current `X-SG-*` contract, so each direct provider connector needs its own verifier and mapper. A customer may build or operate a separate adapter/bridge, but the current gateway is not a generic vendor-webhook receiver. The planned admin experience should show which path applies, collect/rotate credentials securely, map service and owner, send a test, and show last delivery. The gateway remains an optional downloadable, customer-self-hosted option for its current probe checks; no extra application SDK should be required for standard alerts once connectors exist.

Official references: [Alertmanager webhook receiver](https://prometheus.io/docs/alerting/latest/configuration/), [Grafana webhook notifications](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/integrations/webhook-notifier/), [Uptime Kuma](https://github.com/louislam/uptime-kuma), [GitHub webhook events](https://docs.github.com/en/webhooks/webhook-events-and-payloads), [GitHub signature validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [Dependabot alerts](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-alerts), and [Sentry webhooks](https://docs.sentry.io/integrations/integration-platform/webhooks/).

### Marketplace release target (not ready to upload yet)

Marketplace publication is a required product goal, not an optional stretch. Before the owner uploads/submits the listing, complete the release gate in `BUILD-PLAN.md` §18 and §19: customer-facing setup, working first-wave connectors, the full-page incident workspace, privacy/security and data-flow disclosures, support/listing assets, and clean-tenant install/upgrade/uninstall validation. The Jira app must work without a required Docker gateway or separate SignalGraph-hosted service. Preparing the package does not publish it; the owner decides when to submit.

Key modules:
- `src/lib/intake.js` — HMAC verify, skew, dedup, 202-after-durable
- `src/lib/signing.js` — canonical prefix + constant-time compare
- `src/lib/processing.js` — fingerprint + occurrence counting + recovery guard
- `src/lib/routing.js` — Jira incident create/update, triage, runbook evidence
- `src/lib/approvals.js` — immutable proposal + atomic execute + issueLink
- `src/lib/explorer.js` — Incident Explorer view model (graph nodes/edges + evidence)
- `src/lib/simulator.js` — in-app signed-event simulator
- `src/agents/context.js` — Rovo action `get-incident-context`

---

## Repository layout

```
app/                      # the Forge app
  manifest.yml            # modules: global page, Custom UI issue panel, intake/diag web triggers, rovo:agent
  src/
    lib/                  # signing, intake, processing, routing, approvals, repo, explorer, simulator
    resolvers/            # UI + issue-panel resolvers
    frontend/
      main-ui-kit/        # UI Kit Operations dashboard
      explorer/           # Custom UI (React + React Flow) Inspector Explorer (Vite)
    agents/context.js     # Rovo action handler
  vite.config.js          # builds the Custom UI explorer into app/build/explorer
BUILD-PLAN.md             # test-gated build plan + gate status log
SignalGraph-Implementation-v3.md  # full product/architecture handbook
```

---

## Setup and deploy

Requirements: **Node.js 24** (use nvm: `nvm install 24 && nvm use 24`), `@forge/cli@latest`.

```bash
# 1. Auth (Atlassian API token)
forge login                       # or: forge login --email you@x.com --read-token --non-interactive

# 2. Provision a 90-day demo site (Jira + Confluence + JSM + Rovo)
forge site provision

# 3. Install deps + build the Custom UI bundle (build/ is git-ignored)
cd app
npm install
npm run build:explorer            # -> app/build/explorer (required before deploy)

# 4. Deploy + install
forge deploy -e development --non-interactive
forge install --upgrade --demo-site --product Jira -e development --non-interactive
forge install --upgrade --site <your-site>.atlassian.net --product Confluence -e development --non-interactive
```

> `app/build/` is intentionally not committed. Always run `npm run build:explorer` before
> `forge deploy`. The app id / site / cloudId are recorded in `BUILD-PLAN.md` §0.7.

### Diagnostics / simulator (dev helpers)

- App global page → **Run integration diagnostics** (Jira create, Confluence read, KVS round-trip)
- App global page → **Simulator** buttons: outage / 5 duplicates / recovery
- Web trigger (dev): `.../diagnostics?issueKey=OPS-1` (explorer payload), `?agent=OPS-1`,
  `?propose=OPS-1`, `?approve=<proposalId>`, `?simulate=outage`

---

## Security model

- HMAC-SHA256 over `v1\nPOST\n<source>\n<event>\n<keyId>\n<timestamp>\n` + exact UTF-8 body;
  constant-time compare.
- 5-minute timestamp tolerance; persistent event-ID dedup; payload-hash conflict detection.
- Payload size limit; identifier-format guards; secrets never returned to the browser.
- Approvals bind actor/tenant/issue/action/payload-hash/expiry; re-checked and consumed once;
  agent output is advisory and never executed — the UI creates structured, hashed proposals.
- Evidence keeps **links + provenance**, not restricted page bodies.

The gateway's `security_scan` is a basic configuration-hygiene check, **not** a vulnerability scanner, penetration test, or breach detector. Dependency monitoring currently compares versions with npm `latest`; it does not query vulnerability advisories or determine exploitability. Treat findings as triage signals that require validation. Only point a gateway at systems the customer owns or is explicitly authorized to test.

## External gateway quick start

See [`external/gateway/README.md`](external/gateway/README.md). A customer needs a registered SignalGraph source ID, active key ID and base64 HMAC secret in the Forge app, plus the intake URL. The gateway currently has no self-service source-registration UI, so an administrator/operator must provision that source. Start with a non-production endpoint and conservative polling intervals. The gateway initiates outbound connections only and exposes no inbound port.

Current gateway checks are source-level only (JavaScript syntax and signer self-test). Docker is not installed in the development sandbox, so Compose configuration has not been runtime-validated here.

### Acceptance tests (verified against the live app)

| Test | Result |
|---|---|
| Invalid signature / malformed / missing | `401` |
| Stale timestamp | `401` |
| Unknown source | `401` |
| Exact retry (same event ID + body) | `200`, no duplicate |
| Same event ID, different body | `409` |
| Invalid schema | `400` |
| Oversized payload | `413` |
| 5 distinct observations → one incident | count 1..5 |
| Recovery then stale "open" | stays `recovered` |
| Approve → linked remediation; replay approve | one issue; replay = no dup |

(10/10 intake security checks passed — see `BUILD-PLAN.md` §0.8.)

---

## Bonus targets

- **Best Agents** — native `rovo:agent` + `action` (implemented).
- **Best Teamwork Graph** — persisted-query consumption with per-node provenance (fallback to
  the labelled local mapping when scopes/queries are unavailable).
- Marketplace — required distribution target; not ready to upload until the release gate is complete.
- MCP — optional stretch.

## Notes / limitations

- Forge KVS is the store; Forge SQL is not assumed.
- Teamwork Graph requires org-admin scope grants and a persisted query registered in Query
  Builder; when unavailable the explorer shows a clearly-labelled local mapping.
- Demo incident keys (e.g. `MOBL-62`) are seeded; graders can use the in-app simulator.
- Provider setup, the full-page graph, water-utility showcase, and configurable incident task distribution remain planned. Marketplace upload is blocked on its release gate.
