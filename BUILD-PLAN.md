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
| Demo site | **https://one-atlas-fwzl.atlassian.net** (free Forge demo site; Jira project `AQF`; AquaFlow spaces `AQIOT`, `AQMOB`, `AQWEB`, `AQHW`, `AQBILL`, `AQCARE`; runbook page `3473409`) |
| cloudId | **b3626369-1acd-4016-950c-87956f72c1f4** |
| Install | development env on `one-atlas-fwzl`: Jira `aa882d6e-3242-403c-8f6e-9e81c34b6632`; Confluence `5d383ffa-33e5-4625-8864-16ae3215985b` |
| App files | `app/` subdir (manifest at `app/manifest.yml`); docs at repo root |

**Toolchain note (important for this environment):** non-interactive shells here do not load nvm, so
prefix Forge commands with the Node 24 bin:

```bash
export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
cd app && forge deploy -e development && forge install --site one-atlas-fwzl.atlassian.net --product Jira -e development --confirm-scopes && forge install --site one-atlas-fwzl.atlassian.net --product Confluence -e development --confirm-scopes
```

**Scaffold decision:** the preset generated a **UI Kit (`@forge/react`, `render: native`)** app with a
`jira:globalPage` + `jira:issuePanel`. React Flow needs full React, so at **G2/G7 we convert panels to
Custom UI** (bundled React) to support Atlaskit + React Flow. Scope/permission additions happen in G2.

---

## 0.8 Gate status log

> Historical gates G1–G15 below were verified on the previous `one-atlas-flrh` demo site. The current
> live development site is **`one-atlas-fwzl.atlassian.net`** (see §0.7); newer P0/I rows use the current
> demo incident keys.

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
| P0d | ✅ done (deploy pending) | Post-acceptance processing is now durable + reconcilable: inbox records carry stage/attempts/claimedAt, inline intake uses a lease-based `claimInbox`, a new `scheduledTrigger` (every 5 min) retries failed/accepted/stale events and dead-letters after 5 attempts, and the admin tab shows processing counts + stuck/dead-lettered events. Correlation is persisted to the inbox before Jira routing, so a timeout-after-create retry does not double count; routing remains fingerprint-idempotent (one incident). KVS itself has no atomic CAS, so the claim narrows rather than perfectly eliminates concurrent races. `forge lint` clean. |
| P0b | ✅ done (deploy pending) | Impact graph now distinguishes **observed** (blue, solid, from signed events/Jira), **configured** (purple, from admin mappings) and **inferred** (amber, dashed, `impactedServices`) relationships. Every node/edge carries provenance, basis and last-verified time; the fabricated "release/recent change" edge was removed. Unmapped owners show `unknown`/triage and get no owner edge. Keyboard-accessible list view lists nodes + relationships with status/basis. `forge lint` + explorer build clean. |
| P0a | ✅ done (deploy pending) | Admin-only **Sources & mappings** tab on the global page: create/rotate/revoke a source (secret shown once), copyable intake URL + wire contract, signed test event through the real intake pipeline, source→asset/env/project/issue-type/owner/team/runbook mapping, delivery health (last received/status/count). Jira-admin auth check on all mutations. `forge lint` clean. Since deployed and live-verified on the demo site (see deploy note below). |
| I2 | ✅ live verified | First direct connectors: **Prometheus Alertmanager** and **Grafana** web triggers with provider-specific auth (Bearer/basic vs HMAC-SHA256 + optional timestamp), grouped-payload normalization to one canonical event per alert, `firing`→`open`/`resolved`→`recovered`, stable event/dedup IDs, provider selection and provider-aware test event in the admin tab. `npm test` fixture tests; `forge lint` clean; explorer build clean. Live-validated: real Alertmanager (`AQF-65`), Grafana-signed payload (`AQF-72`). Customer-instance validation still required. |
| P0c | ✅ done | Gateway hardened: Zod monitor schema, durable bounded spool with persisted event IDs, exponential backoff+jitter, dead-letter file + operator instructions, no-overlap scheduling, transition/heartbeat suppression, SSRF guards (scheme/credentials/host allowlist/private opt-in/metadata block/redirect downgrade), timeouts/response-size caps, redacted evidence. `npm run check`, `npm test` 9/9, `npm run test:sign` pass. On 2026-12-07 Docker 29.10.1 validated `docker compose config`, image build/start, a local signed delivery (202) and a restart retry reusing the same eventId (202, spool drained); gateway→live-Forge delivery verified (`AQF-43`). Dead-letter replay CLI implemented (`src/replay.js`, unit/local-stub tested; not yet exercised on a live dead-lettered entry). |
| P0e | ✅ code done (browser check pending) | Dedicated full-page incident workspace via Custom UI `jira:projectPage` (`signalgraph-incident-page`, layout blank) opened from the issue panel at `/incident/<issueKey>` through `router.navigate`. Fit-to-view, node search, keyboard-accessible list view, node detail drawer with bounded evidence, and node health (`healthy`/`degraded`/`down`/`stale`/`impacted`/`unknown`) derived from typed observations and kept separate from incident lifecycle. Resolver authorization checks `api.asUser()` issue visibility. Deployed as v5.3.0; explorer payload verified live; browser navigation pass still pending. |
| I4 | ✅ live verified | AquaFlow synthetic smart-water demo: 13 mapped layers (smart meters → field hardware → IoT gateway → ingestion → readings → consumption → billing → invoices → tenant ledger/care → mobile/web, plus a separate payment path), per-layer teams and per-layer AquaFlow runbooks and inferred impact chain. Scenarios: lost meter cohort, hardware fault, IoT gateway outage, stale readings, ingestion errors, billing rejections, invoice delay, mobile/web issues, payment failures, recoveries. `demo:true` scope fields surface in the explorer; payment evidence explicitly states it is a separate path. Live: `AQF-3` health `down` + full chain + meter runbook `3833857`; hardware `AQF-11` (runbook `3866625`), IoT `AQF-17`, mobile `AQF-23` (`3112971`), web `AQF-27` (`3277062`), payment `AQF-31` (`3997697`). |
| I5 | ✅ live verified | Admin-editable deterministic routing rules (priority, service/source/environment/severity match, project/issue type/owner/team/runbook/SLA) with asset-mapping fallback and no guessed owner. Rules can declare bounded task templates; auto tasks are created once by deterministic Jira label, approval-gated tasks become immutable proposals. Incident records store rule/rationale/SLA; the workspace lists linked tasks with status and an approve action. Live (demo): `AQF-3` rule `aquaflow-meter-path` created tasks `AQF-4`–`AQF-8`, re-simulation reused the same keys (no duplicates), and approving the tenant-communication proposal created `AQF-36`; the payment path created `AQF-31` with auto task `AQF-32`. Hardware/IoT/mobile/web paths created `AQF-11`/`AQF-17`/`AQF-23`/`AQF-27`. Group assignment verified on `AQF-3`: assigned to Kevin Campbell (`aqf-iot`), tasks to Max Taylor (`aqf-iot`), Ada Isadora (`aqf-billing`), Ryan Lee (`aqf-iot`) and keya brian (`aqf-customer-care`), with watchers/skills/rationale visible to Rovo. Assignment is round-robin group membership, not on-call availability. |
| I6 | 🟡 validation mostly done (not upload-ready) | Marketplace release pack in `SUBMISSION.md`: listing copy, scope justifications, data-flow/retention, privacy/EULA/support checklist, screenshots list and go/no-go. Live-validated: real Alertmanager (`AQF-65`), Grafana protocol (`AQF-72`), gateway→live Forge (`AQF-43`), per-layer runbooks, task harness (33 tests), install/upgrade/uninstall on second site (`sgraph`). Pending: authenticated browser pass/screenshots, separate-org clean install/data-deletion confirmation, legal/support assets, owner go/no-go. |

**Deploy note:** `forge deploy` still times out intermittently; retries succeed. Development deploys: **v5.3.0** (full-page workspace), **v5.5.0** (AquaFlow showcase), **v5.6.0** (routing rules + follow-up tasks), **v5.7.0** (routing-rules admin polish), **v5.8.0** (site-configurable demo runbook), **v5.9.0** (diagnostics probe self-cleanup), **v5.10.0** (demo-site runbook), **v5.11.0** (demo runbook refresh), **v6.0.0** (group assignment/watchers + `manage:jira-configuration` scope) and **v6.1.0** (owner display polish), **v6.2.0** (routing-rule example polish), **v6.3.0** (AquaFlow tenant/demo reshape) and subsequent deploys for per-layer runbooks, provider live validation, task harness and availability hook, **v6.10.0** (briefing-first incident workspace: what-happened/affected/start-here cards, scope KPI tiles, snake impact-chain layout, display-name-only owners, human-readable dates; `src/lib/briefing.mjs` + 5 unit tests, 38 app tests total; live payload verified for `AQF-3` via diagnostics — browser pass still pending)., **v6.11.0** (evidence-based impact assessment: downstream services classified affected/working/unknown from their own fresh incident signals — `src/lib/impactAssessment.mjs`, 42 app tests; AQF-3 shows 1 affected service and downstream unknown until they signal; also-signalling then recovered/working AQF-11 live-verified via simulator; mobile/web demo scope no longer inherits meter-cohort counts; browser pass still pending)., **v6.12.0** (approval-flow fix: proposals indexed per issue + exposed in explorer payload so pending proposals survive refresh; two-step Propose→Approve UI with busy states, expiry handling, and a top banner with Open-issue action — live-verified propose→approve→AQF-99 + replay-safe on AQF-3), **v6.13.0** (SmartAd Media demo replaces AquaFlow: 20 Nairobi screens + campaign app + playout scheduler assets, 2-screens-down simulator with per-screen ad schedules, screen/campaign/review routing rules with recovery-only advertiser all-clear tasks, legacy AquaFlow KVS purge on seed, `sad-*` Jira groups; live-verified AQF-104/AQF-107 with assignments, pending advertiser notices, recovery → all-clear + make-good tasks) and **v6.14.0** (diagnostics demo asset updated to SmartAd) and **v6.15.0** (fix: newer open event reopens a recovered incident in routing — correlation reopened but incident state stayed `recovered`; live-verified screens-down → recovered → down cycle on AQF-104/107) and **v6.16.0**/**v6.17.0** (demo project switched from AQF to new `SAD` Jira project created for SmartAd — `DEMO_PROJECT_KEY='SAD'`, demo routing seeds force the demo project, seed purge re-files SmartAd incidents from the old AQF project; live: SAD-1/SAD-4 investigating with SAD-2/3/5/6 tasks, all 65 AQF issues closed) and **v6.18.0**/**v6.19.0** (site cleanup: AQF Jira project deleted — only SAD remains; six Confluence spaces renamed to SmartAd names (keys unchanged, display names updated) and runbook page 3473409 retitled 'SmartAd Screen Operations Runbook'; routing now always refreshes runbook evidence title so renames propagate — live-verified on SAD-1) and **v6.20.0**/**v6.21.0** (demo project renamed SAD -> SMAD: Jira project key renamed server-side so SAD-1..6 became SMAD-1..6, `DEMO_PROJECT_KEY='SMAD'`, seed migrates KVS incident/task/evidence/correlation keys to SMAD preserving numbers and sweeps stale SAD-* task issue keys; live-verified SMAD-1/SMAD-4 investigating with SMAD-2/3/5/6 tasks) and **v6.22.0** (issue-panel startup fix: panel no longer awaits `view.createHistory()` (can hang in panel context leaving 'Loading…' forever), bridge calls wrapped in timeouts with visible loading stages, React error boundary with reload — backend payload for SMAD-1 verified healthy) and **v6.23.0** (discoverability + graph: incident descriptions now lead with a SignalGraph workspace link (patched with the real key after creation) and affected-ads/client lines; screen graphs gained per-ad 'not playing' nodes from schedule/proof-of-play evidence; panel graph moved above incident summary — live-verified on SMAD-1/SMAD-4 descriptions and SMAD-23 auto-link) and **v6.24.0**–**v6.26.0** (pre-digested incidents: rich ADF descriptions with corrected workspace URL incl. Forge env segment, affected ads/clients, owner and clearing rules; ad nodes in screen graphs; monitoring-verified clearing — auto-Done on recovery signal, Jira-status sync both ways, `jira-transition` verification webtrigger reopens unconfirmed Done marks (header-array response fix), Connect & setup tab, standalone `demo/smartad-simulator.html`; live-verified down→Done(rejected/reopened)→recovery(auto-Done)→down cycle on SMAD-1/SMAD-4) and **v6.27.0** (simple board landing: SignalGraph project page with no issue selected now shows an operations summary (active incidents, owners, reopen counts) + drag-and-drop To Do/In Progress/Done board for incidents and tasks — incident-to-Done drags are verification-gated; verification reopen #2+ uses confirm-first wording and reopens Done linked tasks with comments — live-verified double-reopen cycle on SMAD-1/SMAD-2) and **v6.28.0**/**v6.29.0** (simplified SignalGraph board landing: assignee-first cards with Start/Done/Reopen buttons alongside drag-and-drop, pending-approval tasks moved to a dedicated approval strip with inline Approve & create (stale recovery-only approvals hidden while incident is down), monitoring reopen now also reopens Done linked tasks — live-verified board payload: SMAD-1/SMAD-4 + tasks in To Do, 3 genuine approvals awaiting) and **v6.30.0**/**v6.31.0** (SignalGraph tab corrected to a briefing overview — no-issue landing shows per-incident what-happened/affected/done/remedy instead of a task board or error; task management stays on Jira's native Board (board-creation API removed upstream, Jira provisions it on first UI visit); recovery-only tasks tagged at creation and filtered from briefings/overview while incident is down — live-verified overview payload for SMAD-1/SMAD-4/SMAD-23) and **v6.32.0** (professional incident-intelligence redesign — global-page secondary navigation (Overview/Incidents/Monitored assets/Dependency graph/Integrations/Automations/Reports/Settings), executive KPI tiles + fleet health derived from each asset's own latest incident, compact priority-ordered incident cards, integrations catalogue with honest available/planned labelling + heartbeat-watchdog policy simulator, reports from recorded incidents only (availability/detection explicitly not measured), tabbed incident workspace (Overview/Impact graph/Tasks/Timeline/Evidence) with briefing separating confirmed facts from unconfirmed possible causes, quantified business impact and a Decision-required box, Atlassian design tokens throughout; pure derivations in `src/lib/dashboardView.mjs` + unit tests (56 app tests), visibility-filtered overview aggregates in both resolvers; live-verified on the demo site via diagnostics `?overview=1` — counts: 3 active / 3 high-priority / 3 awaiting approval, fleet 22 assets (2 offline, 1 degraded, 19 unknown), business impact 6 campaigns / 480 scheduled plays, SMAD-1 208 plays + SMAD-4 272 plays + SMAD-23 API card; browser pass still pending) and **v6.33.0** (fix: project-page overview cards rendered the `chip()` style object as a React child (minified React error #31) — priority/state pills now wrap the chip style correctly; static audit confirms no remaining style-object-as-child occurrences in either frontend) and **v6.34.0** (fix: overview "View incident" clicks did nothing — `router.navigate` to the same project-page module is a no-op and the iframe app's startup effect runs once; overview now navigates in place via App state (`openIncidentInternal` loads the incident context, workspace gains an "All incidents" back action incl. error/forbidden screens); SMAD-1 payload re-verified live via diagnostics (briefing facts/causes, business impact 208 plays, graph 7 nodes/6 edges, 5 tasks, 12 evidence); browser pass still pending) and **v6.35.0** (demo + performance pass: simulator demo controls grouped/sorted by asset with a resolve/recovery for every failure type — screens, campaign app, review queue (new), playout scheduler (new), generic API — in both the global-page simulator and `demo/smartad-simulator.html` (whose incident cards now sort active-first, then severity, then most recent); recovery events zero the failure counters in evidence (`recoveryCounterPatch`, unit-tested); overview enrichment is now a light KVS-only path (stub graph + pure briefing derivation) instead of a full `getIncidentContext` + Teamwork Graph enrichment per card, with evidence/tasks read once per incident and reused for aggregates — diagnostics `?overview=1` end-to-end ~12s → ~10.5s against a ~9s probe floor, payload shape/counts verified live (cards, owners, task progress, fleet and business-impact aggregates equivalent); explorer bundle split so React Flow loads lazily only when a graph is shown (main chunk 407KB→258KB, gzip 126KB→78KB; graph chunk 149KB on demand); 57 app tests; browser pass still pending) and **v6.36.0** (approvals/episodes/fleet-graph pass: root-caused `not_pending` approvals — task proposals expire after 15 min while tasks stay pending-approval, so expired proposals now report `expired`, tasks surface `proposalStatus`/`proposalExpiresAt` in the explorer payload, and the workspace offers "Create fresh proposal" (`createTaskProposal`, visibility-checked) which dedupes by deterministic label before minting anything; `approveProposal` likewise searches the deterministic label before creating — one remediation per incident, task reuse instead of duplicates, `alreadyExisted` surfaced in UI; correlation is episode-based (`src/lib/correlation.mjs`, unit-tested): recovery closes an episode, a newer failure files a NEW incident with an episode-scoped label (`sg-<fp>-e<n>`) leaving the recovered issue closed, stale opens still collapse; recovery-first healthy heartbeats are heartbeat-only (asset heartbeat registry in KVS, no Jira issue created) and turn fleet assets green for 24h — demo "Simulate healthy fleet report" sends them for all non-down screens; always-visible operations graph on the project overview (all assets coloured by own latest signal, configured-dependency arrows, click red/amber to open the incident) + silent auto-refresh (overview 15s, workspace 30s/Refresh button); ad graph nodes flip to playing/healthy once proof-of-play confirms all booked plays; 63 app tests; live-verified: healthy report = 20 reported / 0 skipped / incidents unchanged at 5, fleet 22 working 0 unknown after; screens re-failure filed NEW SMAD-967/SMAD-970 (SMAD-1/SMAD-4 stayed recovered) and recovery cleared the new ones; SMAD-1 pending tasks expose proposalStatus=expired; recovered SMAD-1 ad nodes show playing/healthy; browser pass still pending) and **v6.37.0** (rich task descriptions: auto-created follow-up tasks, approval-created tasks and generic remediations now carry an ADF description built at creation time from recorded context — `src/lib/taskDescription.mjs` (pure, unit-tested) + shared `loadEvidenceContext` (latest observation health, quantified scope facts, booked ads): What happened (summary, signal/severity, first/latest signal, correlated observations, latest observation, scope facts), Affected asset (id/location/environment/booked ads), signal-specific What to look for (screen power/network + proof-of-play counts; scheduler push checks; review-queue SLA handling; app/API error checks), template instructions when custom, Context & ownership (display-name assignee, team, SLA, routing rule, linked incident), How this clears; `jiraIssues.createIssue` and the approvals create helper accept ADF pass-through; 66 app tests (builder test caught/fixed an instructions-rendering bug pre-deploy); live-verified via Jira REST on SMAD-1032 (Restore screen… for SMAD-1031: all sections, KES 275,000 exposure, 208 booked plays, Ryan Lee/Field Operations, 60-min SLA) after a screens-down simulation — note the first post-deploy simulate created SMAD-992 with the old plain description (dev-environment propagation lag), the next cycle was rich; demo left all-recovered (11 incidents, fleet 22 working); browser pass still pending) and **v6.38.0** (approvals simplification + duplicate audit: audited all SMAD Task issues created since 2026-12-12 via Jira REST — repeated summaries are per-episode tasks with unique deterministic labels (no true duplicates by dedupe key), exactly one generic remediation per incident (SMAD-245 legacy `sg-remediation`, SMAD-1024 `sg-remediation-smad-994`), no Prepare-apology issue ever created; two orphaned Done `[SignalGraph] diagnostics probe` issues (SMAD-259/260) could not be deleted — API token lacks Delete Issues permission in SMAD (403), flagged for manual deletion; generic remediation simplified to a single contextual action in the workspace Tasks tab ("Ad-hoc remediation": Propose → Approve & create → shows existing/Open; panel Approvals section removed), explorer payload now resolves the existing remediation by deterministic label (`remediation` field, live-verified SMAD-994 → SMAD-1024) so the UI shows the created remediation with its tag instead of offering a duplicate; generic remediations default-assigned to the incident assignee; backend refuses ad-hoc remediation once the incident is recovered (`incident_recovered` — issues are for current problems; recovery-only template tasks exempt and badged with a still-needed hint on recovered incidents); approved tasks flip to Created/Open after reload with already-existed messaging; 66 app tests; browser pass still pending) and **v6.39.0** (auto-close on verified recovery: the recovery transition now also closes linked TECHNICAL tasks with an explanatory comment (`closeLinkedTasksOnRecovery` in jiraIssues.js; pure predicate `shouldAutoCloseTaskOnRecovery` in taskPlan.mjs excludes customer-communication templates and recovery-only work, which starts at recovery; incident auto-Done on recovery signal already existed, premature manual Done still verification-reopened; live-verified screens-down→recovery cycle on SMAD-1173/1176: incidents + restore/verify tasks Done with auto-close comments, reconcile tasks created on recovery left open) and **v6.40.0** (always-on visibility: "Live — updated HH:MM:SS" indicators fed by the existing silent polls (overview 15s, workspace 30s) in both headers, skeleton loading tiles on overview + workspace first paint, README documents the event-driven always-on model — ingestion/processing/reconciliation run without any UI open via web triggers + 5-minute scheduledTrigger, gateway polls only inside customer networks; 67 app tests; browser pass still pending) and **v6.41.0** (Marketplace packaging hardening + integration simplicity: diagnostics web trigger is now inert unless `SG_DIAGNOSTICS=1` is set in the deployed environment (set on development only — production/Marketplace installs can never drive simulate/propose/approve via its URL) and its response no longer returns the simulator source secret (`hasSecret` flag only; live-verified absent); `forge eligibility` reports only the webtrigger-egress RoA note (by design for a webhook-intake product, RoA optional); SUBMISSION.md refreshed with packaging/submission steps and pricing-decision guidance; Integrations tab gains copy-ready provider snippets (Alertmanager YAML, Grafana webhook JSON, generic Node X-SG-* signer with the exact canonical prefix, gateway compose env) using the resolved intake URLs, bulk JSON mapping import (array/{mappings}, max 100, per-row validation + failure report), and a test-event asset default that falls back to the first mapped asset; 67 app tests; browser pass still pending) and **v6.42.0** (submission-readiness pass, diagnostics payload completeness: incident list now includes summary/lastSeen for the demo page cards; same release also lands the Marketplace pack updates — PRIVACY.md/EULA.md/SUPPORT.md drafts from actual data handling with [OWNER:] placeholders, listing icon (512/256/128) + headless-Chrome demo screenshots in `listing/`, SUBMISSION.md go/no-go refreshed; empirically re-verified on the spare `sgraph` site: fresh install empty → MOBL-17 incident created → uninstall Jira+Confluence → reinstall starts empty (Forge wipes app storage on uninstall; tenant Jira issues remain), Rovo context action live-verified with evidence citations — remaining gates are owner-only (authenticated browser pass + Jira-UI screenshots blocked headless by the running Chrome profile lock, separate-Atl-org clean install, legal/pricing review, go/no-go); browser pass still pending) On 2026-12-07 the app was reset and reshaped around **AquaFlow** on the free Forge demo site `one-atlas-fwzl` (project `AQF`, six AquaFlow spaces, runbook page `3473409`); diagnostics is green and the meter/hardware/IoT/data/billing/payment/mobile/web flows plus assigned follow-up tasks were verified. The paid `sgraph` site had the app uninstalled. A browser pass of the project-page navigation remains.
| UI decision | ✅ | Incident Explorer will use **Custom UI + React Flow** (user override of ui-kit-only rule for that module); dashboard stays UI Kit. Deferred to G7. |

- **Diagnostics web trigger** (demo, expiring key): `https://cfc29081-e319-4da1-9121-0c2ea0db69bf.hello.atlassian-dev.net/x1/yAfLki3c0UPCadVhZX27sf7F4Wg`
- **Intake web triggers** (demo): generic `.../Zog3w2mYMs2Mx-RW0J1zSAE9yqs`, Alertmanager `.../Pr5tLDwKRQM2VBs-KU1OA-O3Zoc`, Grafana `.../uqRZPgrUfBHFsxpeHLOizaO5FTM`.
- **Migration:** old `one-atlas-flrh` was deactivated; its app installations were removed and most projects/spaces deleted. The paid `sgraph` site had the app uninstalled. The current free demo site is **`one-atlas-fwzl`** (expires 2027-03-07), reshaped around **AquaFlow**: project `AQF`, spaces `AQIOT`/`AQMOB`/`AQWEB`/`AQHW`/`AQBILL`/`AQCARE`, runbook page `3473409`. Old demo projects were deleted where Atlassian allowed and `ITO`/`ITS`/`PLAT`/`TALLY` were archived; only `AQF` remains active. Old `sg-*` groups were removed; Atlassian demo user accounts remain and are mapped into `aqf-*` groups (account deletion is an Atlassian Admin/SCIM action, not available through Forge).
- **Global page access:** Jira top nav → **Apps** menu → SignalGraph. The short `/jira/apps/<appId>` URL 404s by design; don't use it.
- Diagnostics creates a throwaway probe issue for the write check and deletes it immediately; no probe issues should remain.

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

Agent note: this section and §19 are the current product direction and supersede earlier competition-only decisions above where they conflict. For code tasks, also read `app/AGENTS.md`; the Prometheus Alertmanager and Grafana adapters are implemented and unit-tested, but do not infer live-Forge/vendor validation or support for other providers.

This section supersedes the earlier “skip external gateway” stretch recommendation in §1 and §3. The repository includes `external/gateway`; it is an **optional** monitoring collector, not a prerequisite to the Jira app. Keep the Jira/Forge app authoritative for tenant identity, routing, impact context, incident lifecycle and approvals. Keep the gateway replaceable and customer-operated. The product direction is to connect existing vendors through provider-specific adapters; Alertmanager and Grafana adapters are implemented, while other vendor adapters are not yet shipped. Do not send unmodified vendor payloads to the internal signed intake as if its `X-SG-*` contract were vendor-compatible. Deploy the gateway only for its built-in checks until the remaining adapters exist.

### What is implemented vs. what the plan must not overclaim

- **Forge/Jira core:** HMAC-signed intake, payload dedupe, KVS correlation, Jira issue creation/routing, global dashboard, issue-panel summary, a dedicated full-page incident workspace (Custom UI `jira:projectPage`), mapped owners/runbooks, remediation approval flow and a Rovo context action exist in the repository. The global page includes an admin-only **Sources & mappings** onboarding flow (create/rotate/revoke source, reveal secret once, service→environment/project/issue-type/owner/team/runbook mapping, copyable intake URL + contract, signed test event, last-received health). The graph labels every node/edge as observed, configured or inferred with provenance, basis and last-verified time; node health is derived only from typed observations (`healthy`/`degraded`/`down`/`stale`/`impacted`/`unknown`) and stays separate from incident lifecycle, with a keyboard-accessible list view and a node details drawer. The impact graph is based on configured `impactedServices` mappings plus SignalGraph/Jira data; it is not automatic service discovery or proof of causal impact.
- **Task harness + availability hook:** A pure `taskPlan.mjs` dedupe/partial-failure/concurrency harness is unit-tested (33 app tests). `availability.mjs` + `SG_AVAILABILITY_URL`/`SG_AVAILABILITY_TOKEN` can filter group members through an external availability provider; fallback is deterministic round-robin. No real on-call provider has been live-validated.
- **Group assignment + watchers (I5):** Rules/task templates can set `ownerAccountId`/`ownerEmail`, or `assigneeGroup` (Jira group) to pick a human member round-robin and add group watchers; `skills` is recorded for responders/Rovo. Jira group reads require `manage:jira-configuration`. This is deterministic team assignment, not availability/on-call inference. Live-verified on `AQF-3`.
- **Routing rules + follow-up tasks (I5):** Admin-editable deterministic rules are stored in KVS and evaluated first-match by priority (service/source/environment/severity), falling back to asset mappings without guessing owners. Rules can set project/issue type/owner/team/runbook/SLA and bounded task templates. Auto tasks are idempotent via deterministic Jira labels; approval-gated tasks create an immutable proposal and only become Jira work after human approval. Incident records store the rule/rationale/SLA and the explorer lists linked tasks. Live-verified on `AQF-3` (`AQF-4`–`AQF-8`, reused on re-simulation, approved `AQF-36`; payment `AQF-31`/`AQF-32`).
- **Water-utility showcase:** Synthetic `demo:true` layers, per-layer teams and runbook mappings (one shared demo runbook page), simulator scenarios (meter loss, stale readings, ingestion errors, billing rejections, invoice delay, payment failures, recoveries), demo-scope aggregates and a separate payment path are implemented and live-verified on the demo site (`AQF-3`, `AQF-31`). Owner assignment is intentionally left unmapped for the demo; payment findings are never presented as caused by meter telemetry.
- **First-wave connectors (I2):** Prometheus Alertmanager and Grafana web triggers exist alongside the generic intake. Each has a provider-specific verifier (`src/lib/providerAuth.mjs`), a grouped-payload normalizer (`src/lib/providerEvents.mjs`), recovery mapping, stable event/dedup IDs, per-source credentials, provider selection and provider-aware test events in the admin tab. Fixture-based unit tests pass (`npm test`) and `forge lint` is clean. Live-validated on the demo site: real Alertmanager (`AQF-65`) and Grafana-signed payload (`AQF-72`). Not yet validated against a customer's own instance.
- **External gateway:** Dockerfile, Compose file, environment template, JSON examples, outbound signer/retry, interval scheduler, `http_health`, npm version comparison and basic HTTP security hygiene checks exist. The gateway now has a Zod-validated monitor schema, a bounded durable JSON spool with stable event IDs, exponential backoff with jitter, a dead-letter file, per-monitor no-overlap scheduling, transition-only/heartbeat emission, SSRF guards (scheme/credentials/host allowlist/private-network opt-in/metadata block/redirect checks), request timeouts, response-size caps and redacted evidence. Local verification: `npm run check`, `npm test` (9/9) and `npm run test:sign` pass; Docker 29.10.1 validated `docker compose config`, image build/start, a local signed delivery (202), restart retry with the same eventId, and **gateway→live Forge delivery** (`AQF-43`, 202). The delivery timeout defaults to 60s because Forge may process Jira work inline.
- **Not production complete:** source/secret and service-mapping administration exist for Jira admins (P0a), Forge has a durable inbox + scheduled reconciler with retry/dead-letter visibility (P0d), the gateway has a validated durable spool/backoff/dead-letter path with Docker/local end-to-end evidence (P0c), the full-page workspace is deployed with its payload verified (P0e), and routing rules + idempotent/approval-gated follow-up tasks are live-verified (I5). Remaining gaps: KVS index arrays and correlation/event processing are still vulnerable to concurrent update races (the inbox claim narrows but cannot atomically eliminate them because KVS lacks compare-and-set); task creation relies on deterministic-label dedupe rather than an atomic claim, with pure-planner partial-failure/concurrency unit coverage (33 app tests) but no Forge-runtime/Jira integration harness; the gateway dead-letter replay CLI exists but has not been exercised on a live dead-lettered entry; live browser navigation of the project-page workspace remains unverified. Gateway→live-Forge (`AQF-43`) and live-vendor Alertmanager/Grafana (`AQF-65`/`AQF-72`) delivery are verified.
- **Marketplace status:** not ready to submit/upload yet. A release pack (listing copy, scope justifications, data-flow/retention/privacy/EULA/support, screenshot list, clean-tenant checklist, go/no-go) is drafted in `SUBMISSION.md`. Live validation now covers real Alertmanager, Grafana protocol, gateway→live Forge, per-layer runbooks, task harness, assignment and install/upgrade/uninstall on a second site. Remaining: authenticated browser pass/screenshots, separate-org clean install/data-deletion confirmation, legal/support assets and owner go/no-go. Preparing the app for upload does not authorize publishing it; the owner chooses when to submit the listing.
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
| ✅ P0 | **P0a — tenant onboarding in Forge (implemented)** | Admin-only setup flow creates/rotates/revokes a source and reveals a secret once; maps source → asset → environment → Jira project/issue type → owner/team/runbook; includes copyable intake URL, event contract, signed test event, validation errors and last-received health. No diagnostic trigger or dev-only seed is needed by customers. Deployed and live-verified on the demo site. |
| ✅ P0 | **P0b — truth in impact view (implemented)** | Graph labels observed status separately from configured dependencies and inferred downstream impact; every edge has provenance, last-verified time and basis; unmapped/conflicting ownership lands in triage; administrators can preview/edit mappings; include an accessible list/table alternative. Never present a mapping as observed dependency or confirmed causality. Live node runtime status/detail drawer remains part of P0e. |
| ✅ P0 | **P0e — full-page incident workspace + status-aware graph (code done; browser check pending)** | Issue panel is a compact summary with **Open full incident**; a dedicated Custom UI `jira:projectPage` workspace opens at `/incident/<issueKey>`, fits the graph to viewport, supports node search, list view, and a details drawer. Node health (`healthy`/`degraded`/`down`/`stale`/`impacted`/`unknown`) is derived from typed bounded observations (HTTP status, errors, drift/finding counts) and kept separate from `open`/`recovered`. Unknown/stale is never shown as down. Resolver checks `api.asUser()` issue visibility; evidence is bounded/redacted. Deployed v5.3.0 and payload verified; a live browser navigation pass remains. |
| ✅ P0 | **P0c — operational reliability/security (implemented)** | Gateway has a Zod-validated config schema, bounded durable spool with persisted event IDs, exponential backoff + jitter, dead-letter file and operator instructions, per-monitor no-overlap scheduling, transition-only/rate-limited heartbeat emission, SSRF guards (scheme/credentials/host allowlist/private-network opt-in/metadata block/redirect downgrade checks), timeouts and response-size limits, and redacted evidence. `npm run check`, `npm test` (9/9) and `npm run test:sign` pass. Docker/Compose startup and gateway→live-Forge delivery are validated (`AQF-43`). Dead-letter replay CLI implemented and unit/local-stub tested (10 gateway tests); live-entry replay still unexercised. |
| ✅ P0 | **P0d — Forge processing safety (implemented)** | Durable inbox with `stage`/`attempts`/`claimedAt`, lease-based `claimInbox` (best-effort single-flight; KVS has no CAS), a `scheduledTrigger` reconciler (5 min) that retries failed/accepted/stale events and dead-letters after 5 attempts, and admin processing-health counts + stuck/dead-letter table. Correlation persisted before routing avoids double count on Jira timeout-after-create; routing stays fingerprint-idempotent (one incident). Remaining: an automated concurrency test harness and a Forge-runtime load test before claiming production reliability. |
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

`README.md` now reflects the optional gateway and the scope of its checks. The admin **Sources & mappings** UI replaces the demo-only source-provisioning assumption for creating rotating sources and service mappings. Remaining: update the operator guide after gateway reliability/SSRF safeguards are implemented. Keep the implementation handbook's earlier architecture and G17–G23 as historical design context; use P0/P1 gates here as the release plan.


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

### Status-rich impact graph and AquaFlow demonstration

The full-page incident workspace is implemented as a Custom UI `jira:projectPage`; the issue panel remains a compact summary and deep link. The workspace fits the graph to its viewport, offers search and a keyboard-accessible table/list alternative. The graph still uses local fixed coordinates rather than a general auto-layout engine.

Each node displays a text/icon status and freshness: `healthy`, `degraded`, `down`, `stale`, `impacted (inferred)`, or `unknown`. Show HTTP status (e.g. 503) only where the source actually performed an HTTP check. Use domain-specific evidence for non-HTTP nodes: device heartbeat/readings age, valid-reading count, billing run state and rejected records, or payment authorization/settlement outcomes. A node click opens a details drawer for authorized recent observations, source and timestamp, bounded redacted response excerpt or structured metrics, links/runbook, owner, and upstream/downstream context. Do not expose credentials, full raw logs, tenant PII, or unrestricted response bodies.

Use three distinct edge types: observed signal/flow, configured dependency/data-flow, and inferred impact. Display provenance, direction, last verification and evidence/basis. Lack of telemetry means `stale` or `unknown`, not necessarily `down`; an inferred edge communicates risk/hypothesis, not proven causality. For business-impact counts, use authoritative and permission-appropriate aggregates, disclose the measurement window, and label estimates.

The flagship demo is **AquaFlow**, a fictional smart-water utility. Implemented layers: smart-meter cohort → field hardware → IoT gateway → ingestion API → readings store → consumption calculation → billing run → invoice delivery → tenant ledger/customer care → mobile app/web portal, plus a separate payment-processor path. Each layer is a `demo:true` asset mapping with an AquaFlow team, criticality and runbook. Simulator scenarios cover lost meter cohort, hardware fault, IoT gateway outage, stale readings, ingestion errors, billing rejections, invoice delay, mobile/web issues and payment failures, with recovery variants. The explorer shows the failure path, affected meters/buildings/accounts, billing exposure, stale/rejected/delayed/declined counts and accountable teams, labeled as synthetic demo data and inferred exposure. Incidents/tasks auto-assign to `aqf-*` groups with watchers/skills. Payment evidence states explicitly that it is a separate path and does not prove the meter outage caused declines or tenant non-payment. Live verification on the demo site: `AQF-3`, hardware `AQF-11`, IoT `AQF-17`, mobile `AQF-23`, web `AQF-27`, payments `AQF-31`.

### Automated task distribution model

Routing uses deterministic, administrator-configured rules in KVS: first enabled match by priority on source/service (glob) + environment + severity → Jira project/issue type + owner/team + runbook + response SLA, falling back to the asset mapping. One parent incident is kept per stable fingerprint. Bounded task templates create one linked work item per incident/template key; auto tasks are deduped by a deterministic Jira label and approval-gated tasks become immutable proposals. Incident records store rule/rationale/SLA; the workspace lists task status, role, rationale and an approve action. No owner is guessed. Workload-aware/on-call escalation still requires a verified schedule/capacity integration. Tenant-facing or financial action templates must set `requiresApproval`; Rovo cannot bypass rules or approval.

### Delivery sequence and Marketplace launch gate

Follow this order for net-new product work; each item is a milestone, not a claim that the feature exists. Maintain the current simulator and signed-event path as the test harness throughout.

- **I0 — shared contracts:** Define service/dependency mappings and a typed, bounded node-observation model; keep component health separate from event `open`/`recovered`. Document that `X-SG-*` is the current internal transport, not a provider adapter.
- **I1 — onboarding and mappings:** Add provider/source administration and service/team/owner/runbook/Jira mappings; keep the generic signed-event test and simulator usable.
- **I2 — first direct connectors (live verified):** Prometheus Alertmanager and Grafana adapters are implemented and unit-tested for grouped payloads, recovery transitions, stable IDs, and per-source signature/auth handling. Live-validated: real Alertmanager (`AQF-65`) and Grafana-signed payload (`AQF-72`). Remaining: validate against a customer's own vendor instance.
- **I3 — full-page investigation (code done; browser check pending):** Dedicated Custom UI `jira:projectPage` workspace opened from the issue panel, with fit-to-view, search, list view, node details drawer and typed node health separate from lifecycle. Deployed; payload verified. Remaining: browser fit/navigation/keyboard/redaction pass on the live site.
- **I4 — AquaFlow showcase (live verified):** AquaFlow synthetic smart-water layers (meters → hardware → IoT → data → billing → tenant ledger/care → mobile/web, plus payments) with per-layer `aqf-*` teams and per-layer AquaFlow runbooks, evidence-backed health, affected-scope aggregates, and a separate payment-failure path are implemented. Scenarios cover meter loss, hardware fault, IoT gateway outage, stale readings, ingestion errors, billing rejections, invoice delay, mobile/web issues and payment failures with recovery variants. Live incidents `AQF-3` (meter), `AQF-11` (hardware), `AQF-17` (IoT), `AQF-23` (mobile), `AQF-27` (web) and `AQF-31` (payments) verified the graph, scope, per-layer runbooks and separation.
- **I5 — task distribution (live verified):** Deterministic admin routing rules + asset fallback, bounded task templates, deterministic-label idempotency, approval-gated tenant/financial tasks, rule/rationale/SLA on incidents, and workspace task status are implemented. Live: `AQF-4`–`AQF-8` auto-created; re-simulation reused them; approving the tenant-communication proposal created `AQF-36`; payment path created `AQF-32`. Partial-failure/concurrency planning is covered by the pure task harness; a Forge-runtime/Jira integration harness is still pending.
- **I6 — Marketplace release gate (pack drafted; not ready):** Close P1d. Release copy/scope/flow/retention/checklist are drafted in `SUBMISSION.md`; authenticated browser pass/screenshots, separate-org clean-tenant install/data-deletion confirmation, legal/support assets and the owner go/no-go remain. (Demo-site real-vendor and same-org install/upgrade/uninstall validation are done — see I6 row above.) Do not call it Marketplace-ready until those pass. Deliver an installable Forge app, in-product onboarding, documented and tested first-wave integrations, security/privacy/support/distribution assets, and clean-tenant install/upgrade/uninstall evidence. The Jira product must work without a hosted SignalGraph backend or Docker gateway. This is the go/no-go gate before the owner uploads/submits the listing.
- **I7 — additional connectors:** After the Marketplace baseline is ready, validate Uptime Kuma's exact notification path before support; then add GitHub Actions/Dependabot and Sentry with provider-specific verification and least privilege.
- **I8 — optional gateway packaging:** Publish tagged releases, one-command Compose setup, probe-placement guidance, upgrade/rollback steps, and end-to-end fixtures. The gateway remains optional and does not block Marketplace readiness for the Forge app.

Acceptance is not “webhook request received.” For every first-wave integration, test a firing alert creates exactly one correctly mapped Jira incident, repeated delivery does not duplicate it, resolution updates the same incident, source evidence links remain visible, and invalid signature/replay is rejected. For graph nodes, verify status source/time, valid response details, redaction, graph/list equivalence and no fabricated causal claims. For dispatch, verify each rule/task idempotently yields the intended owner and linked work without duplicate tasks. In the water demo, reconcile displayed counts against synthetic source data and show meter-data and payment-system failures as distinct paths. Keep raw metrics/log ingestion, arbitrary repository scanning, and “breach detection” outside initial scope.
