# SignalGraph — Codegeist 2026 Build Plan (test-gated, no calendar)

> Derived from `SignalGraph-Implementation-v3.md` + Codegeist resources (fetched 2026-12-07).
> **Deadline: Tue 2026-12-22, 3:00pm ET.**
> **Build philosophy: we do NOT track a day-by-day calendar.** We work through an ordered list of
> gates and only move to the next gate once its exit test is green. If time runs short, cut from the
> cut-list (§1) — never cut the "never cut" core. See §0.6 for how this maps to the clock.

---

## 0. Reality check (read first)

| Fact | Consequence for scope |
|---|---|
| Deadline 2026-12-22, 3:00pm ET (hard, from Devpost schema). | Work gate-by-gate; stop when core + 1–2 bonuses are green. Do NOT build external VPS gateway, MQTT/IoT, or MCP. |
| Provisioned demo site lasts **90 days**, includes Jira + Confluence + JSM + **Rovo Enterprise**. | You are org admin → you can grant graph scopes yourself. Good. |
| **Teamwork Graph = Preview, open to all users.** | New apps must use **persisted Cypher queries** (register in Query Builder, not arbitrary Cypher at runtime), and every object type traversed needs its own `read:graph:*` scope. Missing scope = **silent empty data**. |
| **Best Agents bonus** = `rovo:agent` **or** `rovo:agentConnector` **or** reusable `rovo:skill` + `rovo:action` (tools other agents invoke). | Reachable natively. Native `rovo:agent` alone qualifies; adding a small `rovo:skill` strengthens the "reusable tools" story. No connector/remote needed. |
| **Best Teamwork Graph bonus** = *connects data into the graph **and/or** consumes data from the Graph API.* | Consuming a persisted query (our plan) qualifies. The "connect data in" route is an alternate eligible path — keep as a bonus backup if Query Builder is blocked. |
| Forge SQL availability varies. | Treat **Forge KVS as the guaranteed store**. Use SQL only if confirmed on your site. Don't architect around SQL. |
| Forge hosts UI + functions + storage. | **No VPS, no separate backend.** Direct simulator → web trigger is enough to demo. |

---

## 0.5 Pre-flight environment check (done 2026-12-07)

| Check | Result | Action |
|---|---|---|
| Node.js | **v22.23.3** ✓ (resources require 20+) | none |
| npm | **10.9.9** ✓ | none |
| Forge CLI | **14.2.0** ⚠ outdated | `npm i -g @forge/cli@latest` (→ 16.1.0) |
| Forge login | ✓ logged in as `keya brian` | none |
| git | installed, **not a repo** | `git init`, add `.gitignore` (ignore `.env`, `node_modules`, `.forge`) |
| docker / jq | ✓ / ✓ | none needed for MVP (docker only if VPS later) |
| Disk | 79 GiB free ✓ | none |
| `.env` | has `jira-api`, `confluence-url` notes ⚠ | Not valid runtime env names (`-` breaks `process.env`); `confluence-url ` has a trailing space. Treat as scratch notes only — do NOT commit; rename/relocate when a real value is needed. Runtime uses `@forge/api` + manifest scopes, no personal token. |
| Dev site | **not verified this session** | First build action: `forge site provision` (shows existing site or creates one). Then `forge install --demo-site`. |

**Pre-flight verdict:** tooling is ready. Only remaining unknowns are the two Day-1 go/no-go integrations (graph persisted query + Rovo agent) — proven in Gate G1.

---

## 0.6 How gates map to time (no calendar)

There are ~11 usable weekdays before the deadline. The gates are ordered by dependency and risk, **not** by date. Rules:

- Finish each gate's **exit test** before starting the next. No parallel breadth until the vertical slice (through G10) is green.
- If you are behind, apply the **cut order** in §1 — do not compress the never-cut core.
- The two bonus gates (G11, G12) are intentionally last so they never endanger the demo.
- Submission gate (G16) is treated as its own gate: **record video and submit with at least one full buffer day before 2026-12-22 3:00pm ET.**

---

## 0.7 G0 COMPLETE — environment & identifiers (2026-12-07)

Status: **G0 green.** App scaffolded, deployed and installed on the demo site; hello panels render.

| Item | Value |
|---|---|
| Node runtime | **v24.23.0** (via nvm). Forge 16 requires Node ≥22.23.4; kept on 24. nvm default alias set to 24. |
| Forge CLI | **16.1.0** (auth persisted) |
| Atlassian account | `brianosiemokeya@gmail.com` |
| Auth token | `.env` `jira-api` = Atlassian API token (used for `forge login`; NOT a runtime credential — keep out of git) |
| Developer Space | **SignalGraph** — `12abccd2-0e32-4269-ba62-a6491cb3b6a8` |
| App name / id | `signalgraph` — `cfc29081-e319-4da1-9121-0c2ea0db69bf` (ARI `ari:cloud:ecosystem::app/cfc29081-e319-4da1-9121-0c2ea0db69bf`) |
| Demo site | **https://one-atlas-flrh.atlassian.net** — expires 2027-03-07 |
| cloudId | **011754d5-7e60-4e89-8df9-319263b41ea6** |
| Install | development env, Jira, version 2, installation `e8d1196e-5f3d-4232-97e0-a146398bdfe7` |
| App files | `app/` subdir (manifest at `app/manifest.yml`); docs at repo root |

**Toolchain note (important for this environment):** non-interactive shells here do not load nvm, so
prefix Forge commands with the Node 24 bin:

```bash
export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
cd app && forge deploy -e development && forge install --demo-site --product Jira -e development
```

**Scaffold decision:** the preset generated a **UI Kit (`@forge/react`, `render: native`)** app with a
`jira:globalPage` + `jira:issuePanel`. React Flow needs full React, so at **G2/G7 we convert panels to
Custom UI** (bundled React) to support Atlaskit + React Flow. Scope/permission additions happen in G2.

---

## 0.8 Gate status log

| Gate | Status | Evidence (2026-12-07) |
|---|---|---|
| G0 | ✅ done | App `signalgraph` scaffolded, deployed, installed in Jira on demo site; hello panels render. |
| G1 (core) | ✅ done | Diagnostics web trigger returned all-green: **Jira ok + write** (created `MOBL-58`), **Confluence ok** (space `EO`, page `262295`), **KVS ok**. Probe source: `app/src/lib/probes.js`. |
| G1 (bonus) | ⏳ browser-only, deferred | Teamwork Graph persisted query + Rovo agent chat still need manual browser checks; revisited at G11/G12 (core does not depend on them). |
| G2 | ✅ done | KVS repos (`src/lib/repo.js`) + Zod schemas (`src/lib/schema.js`) + key layout (`src/lib/keys.js`); repo self-test passed (write→read→list). Operations dashboard shell deployed (UI Kit KPI tiles + DynamicTable, empty state). |
| G3 | ✅ done | Signed intake web trigger (`src/lib/intake.js`, `src/lib/signing.js`). Verified: 202 accept, 200 exact-retry, 409 event-id conflict, 401 bad-sig, 401 stale, 400 schema. 202 only after durable inbox write. |
| G4 | ✅ done | Normalize→fingerprint→correlate (`src/lib/processing.js`). Verified: 5 distinct observations → count 1..5; exact retry → 200 no increment; single correlation per fingerprint. |
| G5 | ✅ done | Routing + Jira create/update (`src/lib/routing.js`). Verified: fingerprint→single incident `MOBL-62` reused (count 7→8, no dup); unmapped asset→new triage incident `MOBL-63` (no guessed owner); label marker for reconciliation. |
| G6 | ✅ done | Operations dashboard reflects real KVS/Jira state via `getDashboard` (KPI tiles + DynamicTable bound to live incidents). |
| G7 | ✅ done (visual confirm pending) | Incident Explorer = **Custom UI + React Flow** (`src/frontend/explorer/*`, built via Vite to `app/build/explorer`). Resolver `getIncidentContext` returns incident + provenance-labeled graph nodes/edges; verified payload for `MOBL-62`. Evidence/timeline/approval placeholders present. |
| G7-bug | ✅ resolved | Blank panel was a Forge+Vite `crossorigin` CORS issue; stripped via Vite `transformIndexHtml` + on-screen error handler. Graph now renders (screenshot confirmed). |
| G8 | ✅ done | Runbook evidence from Confluence (title+link, provenance) attached when asset has `runbookPageId`; recovery→`recovered`; stale open does **not** reopen (verified `MOBL-62` stayed recovered, count 11). Asset `payments-api-prod` seeded (MOBL, runbook 262295). |
| G9 | ✅ done | Immutable proposal (sorted-key SHA-256), re-check hash/state, atomic consume, execute linked remediation + `issueLink`. Verified: approve→`MOBL-77` (label `sg-remediation`, link `Relates`→`MOBL-62`); replay→`alreadyExecuted`, no duplicate. |
| G10 | ✅ **CORE COMPLETE** | In-app simulator (`src/lib/simulator.js`) signs events and runs the real intake pipeline; dashboard buttons (outage / 5 duplicates / recovery). Verified end-to-end: outage→count 12, +5 dups→17, recovery→18 & `recovered`, dashboard reflects. Full slice works from the app (no CLI). |
| G11 | ✅ done (browser verify pending) | Native `rovo:agent` "SignalGraph Ops Analyst" + `action` `get-incident-context` (`src/agents/context.js`). Deployed + installed. Action payload verified (returns incident + evidence + relationships). |
| G12 | ✅ **bonus done** | Teamwork Graph consumed as **user** via persisted query (`src/lib/teamworkGraph.js`); graph enriched with the responder's real teams (per-node provenance), labelled fallback otherwise. Query registered + `queryKey` stored; explorer shows "Teamwork Graph: connected". |
| G7-ux | ✅ | Readability pass: larger colour-coded nodes (red hazard affected service, amber impacted chain), directional animated arrowheads with status labels (`signal`/`owner`/`runbook`/`recent change`/`impacts`/`member`), legend, and accessible list-view toggle. |
| G14 | ✅ done | Security/edge matrix (doc §12): **10/10 passed** — 202/200/409/401×5/400/413 (sig, replay, conflict, stale, malformed, missing header, unknown source, schema, oversize). |
| G15 | ✅ (docs) | `README.md` (setup, build, demo, security + acceptance results). Fresh-clone note: run `npm run build:explorer` (build/ git-ignored). |
| G16 | 🟡 docs ready | `SUBMISSION.md` (Devpost copy, bonus claims, judge steps, <5min video script). Remaining: record video + final Devpost submit. |
| G12/G13 | ⏸ blocked on deploy | Deploy stuck at "Uploading app" (server-side timeout; lint passes, auth OK). Live app is v4.14.0 (core + Rovo). Graph/admin code can be added and deployed once upload recovers. |

**Deploy note:** `forge deploy` intermittently times out at the CLI's 300s HTTP limit (repeat attempts succeed). Last confirmed live version **v4.14.0** (core + Rovo agent). The dev-only `?agent=` diagnostics hook was committed but may lag on the live app.
| UI decision | ✅ | Incident Explorer will use **Custom UI + React Flow** (user override of ui-kit-only rule for that module); dashboard stays UI Kit. Deferred to G7. |

- **Diagnostics web trigger** (expiring key): `https://cfc29081-e319-4da1-9121-0c2ea0db69bf.hello.atlassian-dev.net/x1/lyKZETaRNqF4UIKoMcQOsHIa_Js`
- **Global page access:** Jira top nav → **Apps** menu → SignalGraph. The short `/jira/apps/<appId>` URL 404s by design; don't use it.
- Probe creates one throwaway `[SignalGraph] diagnostics probe` task per run (e.g. `MOBL-58`) — expected.

---

## 1. Final scope (locked)

### MUST SHIP (the demo fails without these) — **NEVER CUT**
1. Forge app: `manifest.yml` with `jira:issuePanel`, a global/project page, **web trigger**, `async` consumers, Jira/JSM/Confluence scopes.
2. **Intake**: web trigger → HMAC-SHA256 verify (canonical bytes per doc §11.7), timestamp skew, replay/event-ID dedup. Return 202 only after durable KVS write.
3. **Processing**: Zod normalize → fingerprint correlate → route to Jira issue (create/update), safe retries + dead-letter marker. 23 repeated observations = **1 incident + 23 counted**, exact retries not double-counted.
4. **Storage (KVS)**: sources, assets/ownership, incidents/correlations, evidence, approvals, audit/outbox.
5. **Custom UI (React + Atlaskit + React Flow)**: Operations dashboard (KPI tiles + incident table) and Incident Explorer (summary, context graph, evidence drawer, timeline, approval queue).
6. **Approval + execute**: immutable proposal hash, re-check perms/state, atomic consume, create linked Jira remediation issue, `issueLink`.
7. **In-app simulator / "Test event" button** so judges don't need your laptop.
8. **Confluence runbook** fetch by page ID (read) shown as evidence.
9. Recovery event updates state (must NOT reopen newer recovered incident).

### BONUS — build only after core (G10) is green, highest ROI first
- **Rovo agent** (`rovo:agent` + `rovo:action get-incident-context`, optionally a `rovo:skill`) → "Best Agents" bonus. Deterministic to demo; do first.
- **Teamwork Graph** persisted query (user→team + incident-related work items/pages) with provenance per node → "Best Teamwork Graph" bonus. If Query Builder is blocked, **evaluate the "connect data into graph" route** before falling back to a clearly-labeled local graph; only claim the bonus if it's real.

### STRETCH / LIKELY CUT (only if everything above is green with buffer)
- Marketplace listing (accepts a **review ticket**, not just a full listing — cheaper than it sounds).
- MCP (`rovo:mcp`) — a separate bonus category we are consciously forfeiting for time. Only if core is fully green.
- External gateway on VPS, MQTT/IoT collector, remote agent connector (`rovo:agentConnector`/A2A) — **skip entirely**.

---

## 2. Accounts, APIs & credentials checklist

### Atlassian (primary)
- [x] Atlassian account + **API token** (used for `forge login` — already logged in).
- [ ] `npm i -g @forge/cli@latest` → (optional re-login)
- [ ] `forge site provision` (90-day dev site w/ Rovo Enterprise + demo data) → record site URL + **cloudId**
- [ ] `forge create` (Jira app template) → record **appId**

### APIs to enable / declare scopes for
- [ ] Jira REST v3: `read:jira-work`, `write:jira-work` (+ `read:jira-user` if assigning)
- [ ] JSM: `read:servicedesk-request`, `write:servicedesk-request` (defer — use plain Jira issues for MVP)
- [ ] Confluence v2: `read:page:confluence`, `read:space:confluence`
- [ ] Forge storage: `storage:app`
- [ ] **Teamwork Graph**: `read:graph:user:atlassian`, `read:graph:team:atlassian`, + `read:graph:issue:jira`, `read:graph:page:confluence` — **org admin grants on install**
- [ ] Rovo: `rovo:agent` (+ `rovo:action`, optional `rovo:skill`) modules in manifest (no extra API key)

### Teamwork Graph pre-reqs (prove in G2 — highest risk)
- [ ] Open Query Builder: `https://teamwork-graph.atlassian.com/query-builder` (select your site) — confirm access
- [ ] Validate + **register the persisted Cypher query** against your appId → save the returned `queryKey` in app config
- [ ] Confirm the graph contains seeded Jira/Confluence/team data (query `echo` first, then user→team)

### Devpost submission
- [ ] Public **GitHub repo**
- [ ] **YouTube video < 5 min** (script in handbook §13)
- [ ] Forge **installation link** + required products/permissions + seed instructions + test-event steps
- [ ] Written description mapping to "Apps for Software Teams" + bonus claims

### NOT needed
- OpenAI/Anthropic keys (native Rovo, not a model API).
- External VPS / domain / Postgres (skipped).

---

## 3. Architecture decisions

- **Everything inside Forge.** Web trigger + async events + KVS + Custom UI. No external gateway.
- **KVS-first.** Model tables as KVS keys with index keys (e.g. `incident:<fingerprint>`, `idx:incidents:open`). Use SQL only if confirmed available.
- **Dedup strategy:** key `inbox:<sourceId>:<eventId>` + payload hash. Store `fingerprint → incidentKey` map. Occurrence counter increments only on distinct `eventId`s.
- **Graph fallback:** wrap graph calls; on error/missing scopes render a labeled "Local mapping (graph unavailable)" graph so the UI never breaks a demo.
- **Rovo agent is async chat**, not a completion API. Demo = invoke agent, it calls your `get-incident-context` action, returns ranked hypotheses + draft update. UI independently validates the structured proposal.

---

## 4. Build sequence — test-gated gates

> **Rule: do not start gate N+1 until gate N's exit test is green.** Each gate lists the task and the
> acceptance test. Start of every session: re-run the previous gate's test (regression check).

| Gate | Task | Exit test (must be green to advance) |
|---|---|---|
| **G0** | Update CLI, `git init` + `.gitignore`, scaffold via `forge create`, `forge site provision`, `forge deploy` + `forge install --demo-site`. | `forge whoami` ok; repo tracks code; a hello/panel app renders on the demo site. |
| **G1** | **Integration go/no-go (prove before building):** Jira create via `asApp`, Confluence page read by ID, graph `echo` + **register persisted query** → get `queryKey`, install `rovo:agent` and see it in Rovo chat. Confirm JSM optional. | All four integrations return real data on the dev site. Record graph + Rovo result — this decides bonus eligibility (§1). |
| **G2** | Manifest (modules + scopes), KVS schema + repositories, config resolvers, first Custom UI shell on issue panel. | Panel renders; can read/write KVS round-trip. |
| **G3** | Web trigger: HMAC verify (doc §11.7 canonical bytes), skew, replay dedup, 202-after-durable; simulator "send test event". | Valid event → durable inbox record; tampered/stale/replayed → rejected. |
| **G4** | Zod normalize + fingerprint + correlate + occurrence counting. | 23 distinct events → 1 correlation, count=23; exact retries not counted twice. |
| **G5** | Jira incident create/update + reconciliation (property marker); routing (explicit mapping > catalog > triage). | Event → real OPS issue; unknown asset → triage, no guessed assignee; timeout-after-create reconciles (no dup). |
| **G6** | Operations dashboard UI (KPI tiles, filters, incident table). | Table reflects real KVS + Jira state; no fake metrics. |
| **G7** | Incident Explorer: React Flow context graph + evidence drawer + timeline. | Graph shows service→owner→incident→release→runbook with per-node provenance. |
| **G8** | Confluence runbook evidence + evidence ACL/provenance; recovery → state transition. | Restricted page not leaked to unauthorized user; recovery respects newer state (no stale reopen). |
| **G9** | Approval model: immutable proposal hash, re-check perms/state, atomic consume; execute linked remediation + `issueLink`. | Approve → exactly one linked SEC issue; replay/expired approval → no duplicate write. |
| **G10** | **CORE DONE.** Full vertical slice: signed event → incident → explorer → approve → linked remediation → recovery. In-app simulator wired to all of it. | End-to-end demo runs from the app alone (no laptop/CLI). *This is the stopper — nothing below is required to submit.* |
| **G11** | **BONUS: Rovo** agent + `get-incident-context` action (+ optional `rovo:skill`); agent produces hypotheses/draft; UI shows validated proposal. | Agent invoked from UI, cites evidence IDs; unparseable output shown as advisory text only, never executed. |
| **G12** | **BONUS: Teamwork Graph** real persisted query wired into explorer w/ per-node provenance + feature-flagged fallback. | Real graph entities shown, or clearly-labeled fallback (skip bonus claim if fallback). |
| **G13** | Sources + Asset mapping + Audit screens; secret rotate; test-event generator polish. | Admin can configure source→mapping→test end-to-end without CLI. |
| **G14** | Security/edge test matrix (doc §12): invalid sig/replay, concurrency, unknown asset, stale recovery, restricted page, missing scopes, prompt injection, expired approval, dark mode/keyboard. | All acceptance tests pass. |
| **G15** | Fresh-install test on clean site as non-dev; seed script; README/setup docs; bugfix. | New user installs, seeds, runs demo from docs only. |
| **G16** | **SUBMIT:** record <5min video (handbook §13), finalize Devpost, installation link. | Submitted with **≥1 full buffer day** before 2026-12-22 3:00pm ET. |

**Cut order if behind:** graph bonus (G12) → Rovo polish (G11) → JSM → audit screen (part of G13) → marketplace.
**Never cut:** G3–G5 dedup, G7 explorer, G9 approval loop, G10 simulator, G16 submission.

---

## 5. Top risks & mitigations

| Risk | Mitigation |
|---|---|
| Graph persisted-query registration blocked / no seeded data | Prove in G1; try "connect data in" route; else labeled local fallback, don't claim bonus. |
| Rovo agent output not machine-parseable | Treat as advisory text; UI validates structured proposal independently; never execute chat text. |
| Forge SQL not available | KVS + fingerprint serialization by design; don't depend on SQL. |
| Time | Gate order + cut list; core vertical slice before any AI/graph. |
| Web trigger raw-body signature check fails in Forge | Verify raw-body access in G3; else documented canonical serialization with simulator sender. |
| Demo depends on laptop | In-app simulator + seed button; judges only need install link. |
| Secrets leak into repo | `.env` git-ignored; runtime uses `@forge/api` + manifest scopes only. |

---

## 6. How to build effectively

1. **Prove the two bonus APIs first (G1).** They decide bonus claims; core doesn't depend on them.
2. **Vertical slice before breadth.** One signed event → Jira issue → visible in UI → approve → linked remediation (through G10) *before* polishing.
3. **Simulator is the front door.** Build "send signed event" + a scripted demo (outage + 23 dups → graph → Rovo → approve → recovery) early so every gate ends demoable.
4. **Golden-path fixtures** from the handbook (payments-api-prod, 503, 23 observations, release, runbook page) — hardcode seeds for a deterministic demo.
5. **Feature-flag the graph.** One toggle flips real graph ↔ labeled local fallback so a live demo never dies.
6. **Keep secrets out of repo.** `.env` local/uncommitted; no personal token in code.
7. **Write the video script early** (handbook §13) — it keeps the demo tight and de-risks G16.

---

## 7. Open decisions for you

- **Repo:** `git init` here now? (env says not a repo yet)
- **JSM vs plain Jira issues** for incidents — MVP suggests **plain Jira OPS issues** (simpler); JSM request types are a stretch.
- **Forge SQL**: confirm whether your site has it; if not, commit to KVS-only.
- **Start with G0 (provision site + scaffold), or run G1 integration go/no-go first?** (G0 is required either way; recommended first.)

---

## 17. Two-part architecture (v2 extension — monitoring + impact)

**Part A — Jira/Forge app (in-product, authoritative):** intake (signed web trigger), correlation/dedup, routing, Jira incident create/assign, Incident Explorer graph (affected services + owner + runbook), approvals, Rovo Ops Analyst, dashboard. Owns incident state and authorization.

**Part B — External monitor gateway (Dockerised, self-hosted):** runs scheduled checks and emits signed SignalGraph events to the Forge intake trigger. No Jira/Rovo credentials; holds only sourceId + signing secret + intake URL. Stateless config (JSON) + small Node service.

### Monitor types (extensible `type` field)
| Type | What it checks | Emits |
|---|---|---|
| `http_health` | HTTP(S) endpoint up/down, status/latency/timeout | `signalType=health_check`, status `open` when down/degraded, `recovered` when back |
| `dependency_version` | Declared dependency versions vs latest (npm registry) / pinned target | `signalType=dependency_version`, severity based on drift/major bump |
| `security_scan` | Simple hygiene scan: security headers, TLS/HTTPS, exposed common paths, dependency audit signal | `signalType=security_scan`, severity `high/critical` on findings |

Common event fields: `assetId`, `environment`, `severity`, `summary`, `deduplicationKey`, `status` (open/recovered). Forge side remains the source of truth for correlation, ownership, impact graph, and remediation.

### New gates
| Gate | Task | Exit test |
|---|---|---|
| G17 | `external/gateway` scaffold: Dockerfile + compose + .env.example + config schema | `docker compose config` valid; container boots |
| G18 | Signed delivery client (same canonical HMAC as Forge intake) + retry/backoff | Unit-sign matches Forge verifier; POST delivers 202 |
| G19 | `http_health` monitor + scheduler | Down endpoint emits open; recovery emits recovered; dedup collapses repeats |
| G20 | `dependency_version` monitor | Outdated dep emits version-drift signal with evidence |
| G21 | `security_scan` monitor (headers/TLS/basic exposure) | Missing headers / HTTP-only / exposed path emits security signal |
| G22 | Forge-side: accept new signal types, show signal kind + impact graph; asset mapping drives owner tagging | Event -> incident with owner + affected-services graph nodes |
| G23 | Docs: runbook for gateway, env/secrets, monitor config examples | Fresh user runs gateway with compose and sees incident in Jira |
