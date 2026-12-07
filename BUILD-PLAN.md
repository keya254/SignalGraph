# SignalGraph — Codegeist 2026 Build Plan (test-gated, no calendar)

> **Agent note:** Sections 0–17 preserve the historical Codegeist build snapshot and include stale environment details and original acceptance gates. Do not treat them as current implementation status or immediate instructions. The active integrations-first direction and verified gaps are in §§18–19; code and tests are authoritative for what exists. Read `app/AGENTS.md` before coding.

> Derived from `SignalGraph-Implementation-v3.md` + Codegeist resources (fetched 2026-12-07).
> **Deadline: Tue 2026-12-22, 3:00pm ET.**
> **Build philosophy: we do NOT track a day-by-day calendar.** We work through an ordered list of
> gates and only move to the next gate once its exit test is green. If time runs short, cut from the
> cut-list (§1) — never cut the "never cut" core. See §0.6 for how this maps to the clock.

---

## 0. Reality check (read first)

| Fact | Consequence for scope |
|---|---|
| Codegeist deadline in this historical plan: 2026-12-22, 3:00pm ET. | Core demo gates were prioritized for the competition; customer integrations and gateway work are now follow-on product scope in §§18–19. |
| Provisioned demo site lasts **90 days**, includes Jira + Confluence + JSM + **Rovo Enterprise**. | You are org admin → you can grant graph scopes yourself. Good. |
| **Teamwork Graph = Preview, open to all users.** | New apps must use **persisted Cypher queries** (register in Query Builder, not arbitrary Cypher at runtime), and every object type traversed needs its own `read:graph:*` scope. Missing scope = **silent empty data**. |
| **Best Agents bonus** = `rovo:agent` **or** `rovo:agentConnector` **or** reusable `rovo:skill` + `rovo:action` (tools other agents invoke). | Reachable natively. Native `rovo:agent` alone qualifies; adding a small `rovo:skill` strengthens the "reusable tools" story. No connector/remote needed. |
| **Best Teamwork Graph bonus** = *connects data into the graph **and/or** consumes data from the Graph API.* | Consuming a persisted query (our plan) qualifies. The "connect data in" route is an alternate eligible path — keep as a bonus backup if Query Builder is blocked. |
| Forge SQL availability varies. | Treat **Forge KVS as the guaranteed store**. Use SQL only if confirmed on your site. Don't architect around SQL. |
| Forge hosts UI + functions + storage. | Forge remains the Jira control plane. Customer tools can send direct provider webhooks where supported; the optional customer-run Docker gateway handles probes/adaptation where needed. |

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

## 1. Historical competition scope snapshot (superseded)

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

### Historical competition stretch / later product work
- Marketplace listing (accepts a **review ticket**, not just a full listing — cheaper than it sounds).
- MCP (`rovo:mcp`) — a separate bonus category we are consciously forfeiting for time. Only if core is fully green.
- The initial competition plan deferred external gateway/MQTT/IoT; the repo now includes an optional Docker gateway. Use §§18–19 for current integration and gateway priorities. Remote agent connector (`rovo:agentConnector`/A2A) remains deferred.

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

### Not needed for the Forge-only demo (may be needed for optional customer-operated probes)
- OpenAI/Anthropic keys (native Rovo, not a model API).
- A separate hosted service is not needed for the basic Jira app or direct webhooks. Customers opting into probes can self-host the gateway; SignalGraph does not require its own VPS.

---

## 3. Architecture decisions

- **Forge-first, integrations-first.** Forge owns tenant configuration, event normalization/correlation, Jira workflow, authorization, graph, and Rovo. Provider-native webhooks are preferred; customer-operated Docker gateway is optional for built-in monitors, network-local probes, or vendor adaptation.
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

## 17. Historical two-part architecture proposal (superseded by §§18–19)

This section preserves an earlier gateway-first proposal. It is not the current product strategy or a reliable implementation-status record. Follow §§18–19 and `app/AGENTS.md` for current direction and feature truth.

**Part A — Jira/Forge app (in-product, authoritative):** intake (signed web trigger), correlation/dedup, routing, Jira incident create/assign, Incident Explorer graph (affected services + owner + runbook), approvals, Rovo Ops Analyst, dashboard. Owns incident state and authorization.

**Historical Part B proposal — optional external monitor gateway:** the repository now contains a small customer-run Node/Docker gateway for scheduled basic checks. It is optional and is not required for the Jira app. Its current scope and verified limits are recorded in §18 and `external/gateway/README.md`; the old gates below are historical, not proof of completion.

### Monitor types (extensible `type` field)
| Type | What it checks | Emits |
|---|---|---|
| `http_health` | HTTP(S) endpoint up/down, status/latency/timeout | `signalType=health_check`, status `open` when down/degraded, `recovered` when back |
| `dependency_version` | Declared dependency versions vs latest (npm registry) / pinned target | `signalType=dependency_version`, severity based on drift/major bump |
| `security_scan` | Basic HTTP hygiene checks (not dependency audit, CVE scanning, or breach detection) | `signalType=security_scan`; validate findings and severity before acting |

Common event fields: `assetId`, `environment`, `severity`, `summary`, `deduplicationKey`, `status` (open/recovered). Forge side remains the source of truth for correlation, ownership, impact graph, and remediation.

### Historical gates (not evidence of completion)
| Gate | Task | Exit test |
|---|---|---|
| G17 | `external/gateway` scaffold: Dockerfile + compose + .env.example + config schema | `docker compose config` valid; container boots |
| G18 | Signed delivery client (same canonical HMAC as Forge intake) + retry/backoff | Unit-sign matches Forge verifier; POST delivers 202 |
| G19 | `http_health` monitor + scheduler | Down endpoint emits open; recovery emits recovered; dedup collapses repeats |
| G20 | `dependency_version` monitor | Outdated dep emits version-drift signal with evidence |
| G21 | `security_scan` monitor (headers/TLS/basic exposure) | Missing headers / HTTP-only / exposed path emits security signal |
| G22 | Forge-side: accept new signal types, show signal kind + impact graph; asset mapping drives owner tagging | Event -> incident with owner + affected-services graph nodes |
| G23 | Docs: runbook for gateway, env/secrets, monitor config examples | Fresh user runs gateway with compose and sees incident in Jira |

---

## 18. Product direction update — two-part product and Marketplace readiness (2026-12-07)

Agent note: this section and §19 are the current product direction and supersede earlier competition-only decisions above where they conflict. For code tasks, also read `app/AGENTS.md`; do not infer that providers are implemented just because templates or plans are described.

This section supersedes the earlier “skip external gateway” stretch recommendation in §1 and §3. The repository includes `external/gateway`; it is an **optional** monitoring collector, not a prerequisite to the Jira app. Keep the Jira/Forge app authoritative for tenant identity, routing, impact context, incident lifecycle and approvals. Keep the gateway replaceable and customer-operated. The product direction is to connect existing vendors through provider-specific adapters; those adapters are not currently shipped. Do not send vendor payloads to the internal signed intake as if its `X-SG-*` contract were vendor-compatible. Deploy the gateway only for its built-in checks until adapters exist.

### What is implemented vs. what the plan must not overclaim

- **Forge/Jira core:** HMAC-signed intake, payload dedupe, KVS correlation, Jira issue creation/routing, global dashboard, issue-panel graph, mapped owners/runbooks, remediation approval flow and a Rovo context action exist in the repository. The current graph does not provide live status/response detail on each node or a full-page incident workspace. The impact graph is based on configured `impactedServices` mappings plus SignalGraph/Jira data; it is not automatic service discovery or proof of causal impact.
- **External gateway:** Dockerfile, Compose file, environment template, JSON examples, outbound signer/retry, interval scheduler, `http_health`, npm version comparison and basic HTTP security hygiene checks exist. Local verification run on 2026-12-07: `npm run check` and `npm run test:sign` pass. Docker is absent from the sandbox, so image startup and `docker compose config` have not been verified.
- **Not production complete:** no customer self-service source/secret provisioning, no durable delivery queue/dead-letter replay in the gateway, no source/asset mapping administration UI, and no production-grade asynchronous processing/reconciliation loop in Forge. KVS index arrays and correlation/event processing are vulnerable to concurrent update races. No end-to-end gateway-to-live-Forge validation was run in this review.
- **Marketplace status:** not ready to submit/upload yet. Complete the Marketplace release gate below after the customer setup path, first-wave connectors, security/reliability checks, full-page investigation, documentation and clean-tenant install are production-ready. Preparing the app for upload does not authorize publishing it; the owner chooses when to submit the listing.
- **Security scope:** `security_scan` checks selected HTTP hygiene signals; it is not a CVE scanner, SIEM, breach detector, or penetration test. `dependency_version` compares declared versions to npm `latest`, not vulnerability advisories, package lockfiles or exploitability. Name the UI and docs “basic hygiene/version drift checks” until real advisory feeds and defensible severity logic are added.

### Recommended simplest customer architecture

```text
Existing monitor / CI / dependency scanner / SIEM
       └─ signed event ─> Forge intake ─> Jira incident + ownership/impact graph + Rovo

Optional customer Docker gateway
       └─ health/version/hygiene check ─> same signed Forge intake
```

Do not put Jira OAuth/API credentials in the gateway. Use one scoped source credential per gateway installation, unique per customer/environment, rotateable and revocable. Prefer a secret broker or Docker/Kubernetes secret mount over a plaintext `.env` on a production host. Do not publish the Forge intake URL or signing secret in a public repository, log, or image. The gateway should egress only to the configured target allowlist, the required package registry, and the Forge intake.

### Next gates (replacing the original G17–G23 as acceptance gates)

| Priority | Gate | Exit criteria |
|---|---|---|
| P0 | **P0a — tenant onboarding in Forge** | Admin-only setup flow creates/rotates/revokes a source and reveals a secret once; maps source → asset → environment → Jira project/issue type → owner/team/runbook; includes copyable intake URL, event contract, signed test event, validation errors and last-received health. No diagnostic trigger or dev-only seed is needed by customers. |
| P0 | **P0b — truth in impact view** | Graph labels observed status separately from configured dependencies and inferred downstream impact; every edge has provenance, last-verified time and basis; unmapped/conflicting ownership lands in triage; administrators can preview/edit mappings; include an accessible list/table alternative. Never present a mapping as observed dependency or confirmed causality. |
| P0 | **P0e — full-page incident workspace + status-aware graph** | Keep the Jira issue panel as a compact summary with an “Open full incident” action; provide a dedicated full-page Jira investigation view. Fit the relevant graph to the viewport and show explicit text/icon states plus freshness on nodes. Keep node health separate from incident `open`/`recovered` lifecycle. Use a typed bounded observation model: actual HTTP status only for HTTP checks; domain-specific readings for devices, billing and payments. Clicking a node opens authorized, bounded, redacted response/evidence and recent observations. Unknown/stale must not be treated as down. Validate Forge page/module routing before implementation. |
| P0 | **P0c — operational reliability/security** | Persist gateway event IDs across restarts or make retries safely idempotent; add bounded disk/SQLite spool or another durable queue, exponential backoff with jitter, delivery status and dead-letter/operator instructions; prevent overlapping monitor ticks; emit only state transitions or rate-limited heartbeats; configure timeout and response size limits; validate all monitor config with Zod; restrict URL schemes/hosts and redirect destinations to mitigate SSRF; redact secrets and sensitive response bodies. |
| P0 | **P0d — Forge processing safety** | Move post-acceptance processing to durable async work where supported, with retry/reconciliation and dead-letter visibility; use atomic claims or serialized per-fingerprint processing; test concurrent duplicate and Jira timeout-after-create cases. Acceptance: durable `202`, one incident under concurrency, no lost recovery, operator-visible stuck event. |
| P1 | **P1a — monitor validation** | Unit/integration tests for up→down→recovery transitions, missed delivery, 429/5xx retry, bad config, timeout, redirect/SSRF rejection and container restart. Run Compose startup and gateway→Forge test on a clean customer-like site before release. |
| P1 | **P1b — monitor product scope** | Rename existing checks accurately. Add genuine OSV/npm audit/GitHub advisory integration only as a separately scoped feature, with source attribution, advisory IDs, package version, fix availability and risk explanation. Never imply a scan proves a breach. |
| P1 | **P1c — install and documentation** | Fresh-site walkthrough from Marketplace install through source setup, first signal, graph mapping and Rovo permissions. Add a 1-command Compose deployment, secret-manager examples, upgrades, backups, retention, uninstallation/data deletion and troubleshooting. Keep a functioning demo/simulator when no gateway is configured. |
| P1 | **P1d — Marketplace release gate** | Make the Jira app independently installable without a separately hosted SignalGraph service or required gateway. Finish customer-facing source/service/owner setup, first-wave Alertmanager/Grafana setup paths, full-page incident workspace, safe routing/task policies, reliability/security gates and customer-ready docs. Confirm Marketplace app/listing linkage and distribution configuration; prepare listing name/tagline, screenshots, supported products, support contact, privacy policy, applicable terms/EULA and DPA, data retention/flow disclosures and scope justifications. Validate fresh install, upgrade, permission changes and uninstall/data deletion on clean test sites. Hold a go/no-go checklist; call the release Marketplace-ready only when every required test and listing asset is complete. The user controls actual upload/submission/publication. |
| P1 | **P1e — idempotent incident task distribution** | Configurable service/environment/severity rules select a responsible team/owner and project/issue type. Create/update one parent incident; create only configured role-based follow-up tasks once per incident and work item; link them, record routing rationale, and escalate on explicit timers or an on-call integration. Unmapped cases go to triage. Human approval is required for customer/billing/financial actions; Rovo may advise, not execute. Test duplicates, retries, reassignment, disabled mappings, and partial failure. |
| P2 | **P2 — commercial/distribution choice** | Decide free vs paid after customer validation. If paid via Atlassian, enable Forge licensing and test active/trial/inactive behavior; if the optional gateway has separate hosting or service charges, state that plainly. Do not make external gateway purchase/deployment a hidden prerequisite for basic Jira functionality. |

### Marketplace answer: make any-company installation low-friction

Publish a Forge Marketplace listing linked to the Forge app. Keep the Jira app installable as a self-contained product and make the Docker gateway optional. The planned Marketplace install should lead to an in-product onboarding wizard: validate Jira permissions, choose/create the incident project, configure sources and service ownership, optionally connect Confluence runbooks, then send a test event and show the resulting incident/graph. Provide a secure copy-once source secret and a ready-to-use Docker Compose or Kubernetes secret example for customers who opt into the gateway. For existing monitoring systems, implement and document provider-specific adapters before advertising direct vendor integrations.

A Marketplace listing is not just a code upload. Atlassian's current guidance requires a linked Forge app/distribution setup and a complete listing; reviewers and enterprise admins expect privacy/security information, scope justifications, documentation, and clear remote-host/data-flow disclosures. Public listings require approval; current guidance says review commonly takes 10–15 business days, subject to queue. See the official [Forge Marketplace listing guide](https://developer.atlassian.com/platform/marketplace/listing-forge-apps/), [listing/onboarding guide](https://developer.atlassian.com/platform/marketplace/onboarding-hub/launch/create-your-marketplace-listing-and-link-your-forge-app/), and [app approval guidelines](https://developer.atlassian.com/platform/marketplace/app-approval-guidelines/).

### Documentation follow-up

`README.md` now reflects the optional gateway and the scope of its checks. Next, replace the demo-only source provisioning assumption with an admin UI and update the operator guide after reliability/SSRF safeguards are implemented. Keep the implementation handbook's earlier architecture and G17–G23 as historical design context; use P0/P1 gates here as the release plan.


---

## 19. Integrations-first intake strategy (2026-12-07)

The product direction is confirmed: customers should first connect monitoring tools they already operate. Do not require application SDKs or a new collector for ordinary alerts. The Forge app needs a provider-aware integration/onboarding layer that turns different vendor payloads into one normalized SignalGraph event. The existing `X-SG-*` HMAC contract remains the canonical **internal gateway-to-Forge** contract; it is not automatically compatible with every vendor's webhook signature.

### Recommended integration shortlist

Start with simple webhook integrations where customers can push only alerts/findings, rather than trying to ingest raw metrics/logs/traces.

1. **Prometheus Alertmanager — first direct integration.** It is an open-source monitoring stack component and has a generic webhook receiver. Its webhook payload already includes firing/resolved status, labels, annotations, alert timestamps, source URL and fingerprint; Alertmanager supports payload customization and HTTP auth/TLS configuration. Add a template/config example that includes `assetId`, `environment`, `severity`, summary, stable source event ID, dedup key and runbook/source URL. Official docs: [Alertmanager configuration and webhook receiver](https://prometheus.io/docs/alerting/latest/configuration/).
2. **Grafana Alerting — first direct integration.** Grafana OSS is open source and self-hostable; Grafana Cloud has separate plan limits. Contact points can send webhook JSON, support templated payloads, and document HMAC-SHA256 webhook signing options. Add a Grafana contact-point template and map `firing`/`resolved` to SignalGraph open/recovered. Do not place secrets in the URL; use secure auth settings. Official docs: [Grafana OSS](https://grafana.com/grafana/download/?edition=oss), [Grafana webhook notifications](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/integrations/webhook-notifier/).
3. **Uptime Kuma — self-hosted uptime quick start.** The official repo describes an MIT-licensed self-hosted monitor and multiple notification integrations. It is a good beginner-facing option, but its notification formats and built-in generic webhook/templating need an integration-specific compatibility test before claiming a one-click direct SignalGraph path. Use a small receiver/bridge or SignalGraph gateway adapter if necessary. Official source: [Uptime Kuma repository](https://github.com/louislam/uptime-kuma).
4. **GitHub Actions and Dependabot — CI and dependency/security events.** GitHub supports HMAC-SHA256-signed webhooks and a `dependabot_alert` event; Dependabot creates alerts for known vulnerable dependencies in the repository dependency graph. The admin setup should explain webhook permissions/events and use only least privilege. Do not promise alert availability for every repository/plan without checking GitHub's current entitlement and permissions. Start with a workflow/webhook integration template; add a native GitHub App/API connector only when customers need alert history/backfill or richer ownership. Official docs: [GitHub webhook events](https://docs.github.com/en/webhooks/webhook-events-and-payloads), [signature validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [Dependabot alerts](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-alerts).
5. **Sentry — application errors and alert events, phase 2.** Sentry's integration platform supports signed JSON webhooks for events such as issue and alert changes, with HMAC-SHA256 and a prompt-response time expectation. A Sentry integration/configuration is more involved than pasting a URL into an alert contact point, so first validate customer setup/entitlement and develop a guided integration or gateway adapter before listing it as an easy connector. Official docs: [Sentry webhooks](https://docs.sentry.io/integrations/integration-platform/webhooks/).

“Free” here means a self-hosted/open-source option or a tool feature that may be available without a paid plan; vendor plans and feature entitlements change. SignalGraph listing copy must link to the tool's current pricing/requirements rather than promise that every integration is free.

### Provider data path and trust boundary

```text
Admin chooses provider + creates source credential
  → provider webhook / alert contact point
  → provider-specific verifier + payload adapter
  → normalized SignalGraph event
  → dedupe, correlation, service mapping, Jira incident
  → impact context + Rovo explanation
```

For each source store a provider type, source ID, active secret/key reference, enabled state, allowed event categories, mapping version and last successful delivery. Verify provider signatures using the exact raw bytes and the provider's documented scheme before parsing. GitHub's SHA-256 signature is HMAC of the raw body prefixed `sha256=`; Grafana's HMAC signature calculation/settings differ from SignalGraph's custom timestamped canonical prefix; Prometheus can use configured HTTP auth/TLS but does not inherently provide a provider HMAC signature. Therefore the implementation must not simply accept vendor data by copying `X-SG-*` headers or disable signature checks for convenience. Use per-provider endpoints or an explicit authenticated adapter route and secrets scoped per source/tenant.

Normalize each provider into a canonical domain event with `eventId`, `source`, `signalType`, `assetId`, `environment`, `status`, `severity`, `summary`, `observedAt`, stable dedup fingerprint/key, source link, runbook URL and bounded evidence. Preserve original provider IDs and payload hash for traceability, but redact secrets and avoid retaining full logs/telemetry. Handle grouped alert batches and resolve/recovery transitions; one provider delivery can contain multiple alerts. Reject unknown mappings to triage rather than inventing an owner. Add contract fixtures from each provider and test retries, replay, duplicate deliveries, event update/resolution, malformed and oversize payloads.

### Admin page and setup flow

The Marketplace installation should open an **Integrations** setup wizard with tiles for “Connect a tool you already use” and “Try a self-hosted monitor.” Each connector card explains the signals it sends, required permissions, provider-side steps, what data is retained, and whether a bridge is needed. Flow: choose tool → create SignalGraph source and show secret once → configure provider webhook/contact point using a copy button or downloadable template → choose service/environment/team/Jira project/runbook mapping → send test → display normalized event preview and health/last-seen status. Include rotate/revoke, test delivery, delivery failures and last-seen timestamps. Do not require customers to paste third-party API keys into SignalGraph when a signed outbound webhook is sufficient.

### Optional self-hosted gateway for endpoint checks

Keep `external/gateway` published in the public repository with versioned releases and downloadable Compose/config examples. Customer downloads a tagged release (not files from the moving `main` branch), supplies a source secret through Docker/Kubernetes secrets, defines target checks, and runs the gateway in their own environment. It sends outbound-only normalized signed events to Forge and contains no Jira API token. Publish checksums and pinned image versions when packaging matures. For services private to their network, place the gateway inside that network. For monitoring a public website from outside the customer's network, they may run their gateway from a separate external host/probe location; a collector behind the same firewall cannot prove external reachability. Clearly disclose that this is a customer-operated monitor with its own availability and resource costs.

### Status-rich impact graph and water-utility demonstration

The existing React Flow graph is an issue-panel prototype with fixed node coordinates. The next product design is a full-page incident workspace; the issue panel remains a compact summary and deep link. Reuse the Forge global page only if its supported module/render mode can carry the selected issue key and full Custom UI; otherwise add a supported Jira page module. The graph must auto-layout and fit its first viewport, offer zoom-to-fit/focus/search/collapse, and provide a keyboard-accessible table/list alternative.

Each node displays a text/icon status and freshness: `healthy`, `degraded`, `down`, `stale`, `impacted (inferred)`, or `unknown`. Show HTTP status (e.g. 503) only where the source actually performed an HTTP check. Use domain-specific evidence for non-HTTP nodes: device heartbeat/readings age, valid-reading count, billing run state and rejected records, or payment authorization/settlement outcomes. A node click opens a details drawer for authorized recent observations, source and timestamp, bounded redacted response excerpt or structured metrics, links/runbook, owner, and upstream/downstream context. Do not expose credentials, full raw logs, tenant PII, or unrestricted response bodies.

Use three distinct edge types: observed signal/flow, configured dependency/data-flow, and inferred impact. Display provenance, direction, last verification and evidence/basis. Lack of telemetry means `stale` or `unknown`, not necessarily `down`; an inferred edge communicates risk/hypothesis, not proven causality. For business-impact counts, use authoritative and permission-appropriate aggregates, disclose the measurement window, and label estimates.

The flagship demo is a fictional water utility serving tenant buildings through automated water meters. Model: meter/device → communications gateway → ingestion API → readings store → consumption calculation → billing run → invoice delivery → payment processor → tenant ledger/customer service. Seed a synthetic fleet and per-layer owners/runbooks. Simulate a lost meter cohort, stale readings, ingestion errors, a billing run rejecting affected records, and delayed invoice counts. Show the failure path, affected meters/buildings/accounts, billing exposure and accountable meter/platform/billing/customer-service teams. Separately simulate payment declines/settlement delay; do not imply a meter-data outage itself caused a payment-processor failure or prove that a tenant failed to pay. Clearly label seed data and inferred exposure.

### Automated task distribution model

Routing starts with deterministic, administrator-configured rules: source/service + environment + severity → Jira project/issue type + owner/team + runbook + response SLA. Create or update exactly one parent incident by stable fingerprint. Optional task templates create a bounded set of linked work items—for example, restore meter connectivity, validate ingestion/replay readings, reconcile the affected billing run, and prepare customer communication—with one task per incident/template key. Replays update or reuse existing work rather than multiplying tasks. Every decision has a visible rule/rationale and audit record; no owner is guessed. If workload-aware dispatch or on-call escalation is desired, integrate a verified schedule/capacity source; do not infer availability from Teamwork Graph membership. Human approval is required before issuing tenant-facing or financial actions. Rovo can summarize and recommend the task plan but cannot bypass rules or approval.

### Delivery sequence and Marketplace launch gate

Follow this order for net-new product work; each item is a milestone, not a claim that the feature exists. Maintain the current simulator and signed-event path as the test harness throughout.

- **I0 — shared contracts:** Define service/dependency mappings and a typed, bounded node-observation model; keep component health separate from event `open`/`recovered`. Document that `X-SG-*` is the current internal transport, not a provider adapter.
- **I1 — onboarding and mappings:** Add provider/source administration and service/team/owner/runbook/Jira mappings; keep the generic signed-event test and simulator usable.
- **I2 — first direct connectors:** Implement and test Prometheus Alertmanager and Grafana adapters, including grouped payloads, recovery transitions, source links, and per-source signature/auth handling.
- **I3 — full-page investigation:** Build the dedicated incident workspace and status-rich graph; keep the issue panel as a compact summary/deep link. Test fit-to-view, node details, permissions/redaction, freshness, stale/unknown handling, keyboard navigation, and the table/list alternative.
- **I4 — water-utility showcase:** Implement the synthetic meter-to-billing-to-payment scenario with evidence-backed status, affected-scope aggregates, distinct failure paths, and observed/configured/inferred edge labels.
- **I5 — task distribution:** Add deterministic routing rules and idempotent role-based task templates. Test unknown ownership, duplicates/retries, partial failure, escalation boundaries, and human approval for tenant-facing or financial work.
- **I6 — Marketplace-ready release:** Close P1d. Deliver an installable Forge app, in-product onboarding, documented and tested first-wave integrations, security/privacy/support/distribution assets, and clean-tenant install/upgrade/uninstall evidence. The Jira product must work without a hosted SignalGraph backend or Docker gateway. This is the go/no-go gate before the owner uploads/submits the listing.
- **I7 — additional connectors:** After the Marketplace baseline is ready, validate Uptime Kuma's exact notification path before support; then add GitHub Actions/Dependabot and Sentry with provider-specific verification and least privilege.
- **I8 — optional gateway packaging:** Publish tagged releases, one-command Compose setup, probe-placement guidance, upgrade/rollback steps, and end-to-end fixtures. The gateway remains optional and does not block Marketplace readiness for the Forge app.

Acceptance is not “webhook request received.” For every first-wave integration, test a firing alert creates exactly one correctly mapped Jira incident, repeated delivery does not duplicate it, resolution updates the same incident, source evidence links remain visible, and invalid signature/replay is rejected. For graph nodes, verify status source/time, valid response details, redaction, graph/list equivalence and no fabricated causal claims. For dispatch, verify each rule/task idempotently yields the intended owner and linked work without duplicate tasks. In the water demo, reconcile displayed counts against synthetic source data and show meter-data and payment-system failures as distinct paths. Keep raw metrics/log ingestion, arbitrary repository scanning, and “breach detection” outside initial scope.
