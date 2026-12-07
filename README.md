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

---

## Architecture

Everything runs inside Forge — no external server required:

| Layer | Implementation |
|---|---|
| UI | Jira global page (UI Kit) dashboard; Custom UI (React Flow) issue-panel explorer |
| Runtime | Forge functions (Node 24), resolvers, web triggers |
| Queue/processing | Synchronous best-effort processing guarded by inbox idempotency |
| Storage | Forge KVS (`@forge/kvs`) with index keys (`src/lib/repo.js`) |
| Integrations | Jira REST v3, Confluence REST v2 (`@forge/api`) |
| AI | Native `rovo:agent` + `action` (no model API key) |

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
- Marketplace / MCP — optional stretch.

## Notes / limitations

- Forge KVS is the store; Forge SQL is not assumed.
- Teamwork Graph requires org-admin scope grants and a persisted query registered in Query
  Builder; when unavailable the explorer shows a clearly-labelled local mapping.
- Demo incident keys (e.g. `MOBL-62`) are seeded; graders can use the in-app simulator.
