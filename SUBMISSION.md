# SignalGraph — Codegeist 2026 submission kit

**Category:** Apps for Software Teams
**Tagline:** From signal to context. From context to action.
**Repo:** https://github.com/keya254/SignalGraph
**App:** Forge app `signalgraph` (`cfc29081-e319-4da1-9121-0c2ea0db69bf`)
**Demo site:** https://one-atlas-fwzl.atlassian.net (SmartAd Media demo on Jira project `SMAD`; runbook page `3473409`)

---

## Short description (Devpost summary)

SignalGraph turns noisy operational signals (monitoring, CI, scanners, IoT) into accountable
work inside Jira. A signed web trigger authenticates and deduplicates events, correlates them into
a single incident while counting distinct observations, and routes it by ownership (with a triage
fallback that never guesses an owner). Responders investigate in a React Flow context graph with
per-node provenance and Confluence runbook evidence, then approve an immutable, hashed remediation
that is created and linked in Jira. A native Rovo agent ("SignalGraph Ops Analyst") cites evidence
and proposes actions — a human always approves. Forge is the Jira control plane. Direct adapters for
Prometheus Alertmanager and Grafana are implemented (provider-specific auth + grouped-alert
normalization), with additional vendor connectors planned. The app also accepts normalized
SignalGraph-signed events. An optional customer-operated Docker gateway provides basic probes.

---

## Built with

Forge (functions, web triggers, KVS, Custom UI), Jira REST v3, Confluence REST v2, React + React
Flow (Vite), Atlassian UI Kit, Zod, native `rovo:agent` + `action`.

---

## Bonus claims

- **Best Agents** — native `rovo:agent` "SignalGraph Ops Analyst" with a `get-incident-context`
  action (evidence + provenance, advisory only, human approval required).
- **Best Teamwork Graph** — designed for persisted-query consumption with per-node provenance and a
  clearly-labelled local-mapping fallback when graph scopes/queries are unavailable.

---

## How to test (judges)

1. Open the demo site → **Apps → SignalGraph** (Operations dashboard).
2. For the current demo, click **Send outage event** → an incident appears; **Send 5 duplicate
   observations** → the same incident's count rises; **Send recovery** → it becomes `recovered`.
3. Open the incident issue → **SignalGraph Explorer** panel: React Flow context graph where each
   node/edge is labelled observed, configured or inferred with provenance, basis and last-verified
   time (plus an accessible list view), and Confluence runbook evidence. Click **Open full incident**
   for the full-page workspace (fit-to-view, search, list view, node details drawer).
4. Back on Operations, open **SmartAd Media demo (synthetic)** → **2 screens down (CBD + Airport Rd)**.
   Two incidents appear (Kimathi Street and Mombasa Road). Open either: the briefing shows that screen
   dark with 0 plays confirmed, the exact ads scheduled on *that* screen today (client, campaign,
   booked plays, KES value), and downstream services honestly as working/no-signal from their own
   signals. Run **Campaign app errors** and **Review backlog** to see submission/review monitoring.
5. In the incident workspace, inspect **Follow-up tasks**: restore + proof-of-play tasks are created and
   assigned to Field Operations/Monitoring, and the advertiser apology/make-good notice is pending
   approval for Marketing Communications. Click **Approve & create** to create it. Then run
   **Recover both screens**: incidents recover, reconciliation is created automatically, and an
   approval-gated all-clear task appears for Marketing to confirm restoration to advertisers.
6. **Propose remediation** → **Approve** → a linked remediation issue is created (replay-safe).
7. In Rovo **Chat**, pick **SignalGraph Ops Analyst** → "Investigate the latest screen outage".

---

## Video script (< 5 minutes)

| Time | Beat | On screen | Say |
|---|---|---|---|
| 0:00 | Problem | Dashboard, a noisy signal list | "Ops teams drown in duplicate alerts and lose ownership context. SignalGraph turns signals into accountable work inside Jira." |
| 0:25 | Setup | Repo + app manifest; Apps → SignalGraph | "Forge is the Jira control plane. Alertmanager and Grafana adapters are implemented; the optional self-hosted gateway adds basic checks." |
| 0:55 | Intake + dedup | Click Send outage, then 5 duplicates | "Signed intake verifies HMAC, rejects replay, and counts distinct observations — one incident, 23 counted, retries never double." |
| 1:40 | Graph | Open incident → explorer | "The context graph shows service, owner, incident, runbook and release with provenance on every node — facts not guesses." |
| 2:30 | Rovo | Rovo chat with agent | "The Rovo agent reasons over evidence and cites evidence IDs, and flags what's missing. It never writes." |
| 3:25 | Approval | Propose → Approve | "Human approval creates an immutable, hashed proposal. On approve it's consumed once and a linked remediation is created in Jira." |
| 4:05 | Recovery | Send recovery; then a stale open | "Recovery marks the signal recovered; a late duplicate can't reopen it." |
| 4:35 | Impact + install | Repo / installation link | "SignalGraph: from signal to context, from context to action — installable from Forge, right in Jira." |

---

## Known limitations (honest)

- Forge KVS is the store (no Forge SQL dependency).
- Teamwork Graph persisted-query consumption requires org-admin scope grants; the explorer shows a
  labelled local mapping when unavailable.
- Remediation is a linked Jira issue for human execution; SignalGraph never performs production
  changes itself.
- The demo's simulator is implemented, and Jira admins have a Sources & mappings tab to create/rotate/
  revoke sources and map services (secret shown once, signed test event, delivery health).
  Prometheus Alertmanager and Grafana adapters are implemented, unit-tested and live-validated:
  a real Alertmanager container delivered a signed alert (`AQF-65`) and a Grafana-signed payload
  created `AQF-72`. Other connectors are planned, not implemented.
- Highlighted roadmap additions — mobile crash/uninstall/rating trend detection and API/web
  flood/attack correlation with a generated incident report and approval-gated response actions
  (e.g. proposed IP block/rate-limit tasks; never automatic) — are planned, **not implemented**,
  and are labelled as such in the README ("Coming next") and on the GitHub Pages site. Other
  essential monitoring (SLO burn, TLS expiry, CI failures, advisory-backed dependency findings,
  cloud saturation) is on the same roadmap (`BUILD-PLAN.md` I9–I11).
- The incident workspace is implemented: a compact Jira issue panel with **Open full incident** and a
  dedicated full-page Custom UI `jira:projectPage` with fit-to-view, search, list view, a node detail
  drawer, and typed node health separate from incident lifecycle. Downstream services are classified
  by their own signals (affected / working / no signal yet) with provenance/basis/last-verified. The
  synthetic SmartAd demo is implemented and live-verified on the demo site (two dark Nairobi screens,
  `SMAD-1`/`SMAD-4`, each listing only that screen's scheduled ads and affected advertisers).
  Deterministic routing rules and idempotent, approval-gated follow-up tasks (including recovery-only
  advertiser all-clear tasks) are implemented and live-verified (restore/proof-of-play tasks created;
  apology + all-clear notices pending approval). Team assignment is live-verified (`SMAD-1` →
  Kevin Campbell / `sad-field-ops`, tasks → Ryan Lee/Max Taylor/keya brian,
  watchers + skills recorded). Assignment is configured group round-robin with an optional
  availability-provider hook; it is **not** a guarantee of on-call availability. Task planning has
  partial-failure/concurrency unit coverage; a live browser pass and a Forge-runtime/Jira integration
  harness remain outstanding.
- The Docker gateway is optional and its `security_scan` is basic web hygiene, not breach detection
  or a full vulnerability scanner. Compose config/image build/start, local signed delivery (including restart retry with the same event ID)
  and **gateway→live-Forge delivery** passed (`AQF-43`, 202). Delivery timeout defaults to 60s because
  Forge can process Jira work inline.
- Marketplace publication is the required distribution target, but the app is not ready to upload or
  submit until customer onboarding, first-wave integrations, security/listing assets, and clean-tenant
  installation/upgrade/uninstall checks pass. The gateway is not a Marketplace prerequisite.

---

## Marketplace release pack (not ready to upload)

Status: core app, SmartAd demo, provider adapters, full-page workspace, routing rules, follow-up
tasks, gateway reliability and group assignment are implemented and deploy-verified. Live validation
done for: real Alertmanager (`AQF-65`), Grafana-signed payload (`AQF-72`), gateway→live Forge
(`AQF-43`), and install/upgrade/uninstall on a second site (`sgraph`, same org — re-verified
2026-12-13 including uninstall-wipes-storage). Privacy/EULA/support drafts and demo listing assets
(icon + control-room screenshots) are prepared. **Do not upload/submit yet.** Remaining: owner
authenticated browser pass + Jira-UI screenshots, separate-tenant (different org) clean install,
owner review/completion of the legal/support drafts (placeholders marked), pricing decision, and
the owner's go/no-go. The owner controls the actual upload and publication.

### Draft listing copy

- **Name:** SignalGraph
- **Tagline:** From signal to context. From context to action.
- **Short description:** Turn monitoring, CI and scanner alerts into one Jira incident with ownership,
  impact context, runbook evidence, approval-gated remediation and linked follow-up tasks. Works with
  Alertmanager/Grafana or signed events; an optional customer-run gateway adds basic probes.
- **Categories:** Monitoring, Incident management, Developer tools
- **Supported products:** Jira Cloud
- **Pricing:** undecided — owner must choose free vs paid before submission (see Packaging notes below)
- **Support:** brianosiemokeya@gmail.com · www.briankeya.tech (owner details filled in 2026-12-13; retention/pricing/governing-law placeholders remain in PRIVACY/EULA)
- **Live site / legal URLs (GitHub Pages, enabled 2026-12-13):** https://keya254.github.io/SignalGraph/ · Privacy: https://keya254.github.io/SignalGraph/PRIVACY.html · Terms: https://keya254.github.io/SignalGraph/EULA.html · Support: https://keya254.github.io/SignalGraph/SUPPORT.html
- **Docs:** repository `README.md` + in-product **Integrations** (sources, copy-ready provider snippets, service mappings incl. bulk JSON import) and **Automations** (routing rules) tabs

### Permissions / scope justification

| Scope | Why it is requested | Data touched |
|---|---|---|
| `read:jira-work` | Read incident/task issues, project/issue-type metadata, and verify the signed-in user can view an issue | Jira issue keys, project metadata, permissions |
| `write:jira-work` | Create/update incidents and follow-up tasks, link issues, assign mapped owners, add watchers, create approved remediation | Incident/task summaries, descriptions, labels, links, assignee, watchers |
| `manage:jira-configuration` | Read Jira group membership to select a configured team member and add team watchers | Group names and member account IDs/display names |
| `read:jira-user` | Resolve/display mapped owner account IDs | Account IDs already configured by an admin |
| `read:page:confluence`, `read:space:confluence` | Attach a configured Confluence runbook as title/link evidence | Page title, page ID/link; no page body is copied |
| `storage:app` | Store sources, mappings, inbox, correlations, incidents, evidence, proposals, tasks and audit records | Tenant-scoped app data only |
| `read:graph:user:atlassian`, `read:graph:team:atlassian` | Optional Teamwork Graph team enrichment as the current user | Team membership visible to that user; falls back when unavailable |

No Jira API token, Rovo credential, or vendor API key is stored by the app. Source secrets are
generated server-side, shown once, stored in Forge storage, and never returned in listings/logs.

### Data flow and trust boundary

```text
Vendor alert / signed event
  → provider verifier (exact raw bytes; vendor scheme) or X-SG-* HMAC intake
  → normalized SignalGraph event + durable inbox
  → dedupe/correlation → mapped Jira incident
  → impact graph + runbook evidence + Rovo context
  → approval-gated remediation/proposals + idempotent follow-up tasks

Optional customer-run gateway (outbound only)
  → signed X-SG-* events → same Forge intake
```

The Forge app is the control plane; no separately hosted SignalGraph service is required. Provider
signatures/auth are verified before parsing; tenant/source identity is resolved server-side, never
trusted from a payload. Admin mutations require Jira administrator permission; full-page reads and
proposal/approval actions verify the signed-in user can view the issue. Raw response bodies, full
headers, logs, telemetry and secrets are not stored as incident evidence.

### Retention and deletion

- Source/mapping records, inbox events, correlations, incidents, evidence, proposals, tasks and audit
  entries live in Forge app storage (KVS).
- Admins can revoke sources and remove mappings in-product. **Uninstall data lifecycle verified
  empirically (2026-12-13, test site `sgraph`):** fresh install starts empty; a simulated incident
  (MOBL-17) was created; after uninstalling Jira+Confluence and reinstalling, app storage was empty
  again (Forge wipes app data on uninstall). Jira issues created by the app remain in the tenant's
  Jira as ordinary issues. Separate-org confirmation still pending (same-org second site done twice).
- Monitor evidence is bounded and redacted; dead-letter files are gateway-local only. See `PRIVACY.md`.

### Screenshots / listing assets to capture

1. Operations dashboard (global page Overview: KPI tiles, fleet health, compact incident cards). **[owner capture]**
2. Compact Jira issue panel with **Open full incident**. **[owner capture]**
3. Full-page workspace: Overview (briefing facts vs possible causes, business impact, decision
   required) + Impact graph fit to viewport. **[owner capture]**
4. Node details drawer showing health/provenance/freshness/observations. **[owner capture]**
5. Follow-up tasks with an approval-gated task + ad-hoc remediation card. **[owner capture]**
6. Automations (routing rules) admin editor. **[owner capture]**
7. Integrations admin tab (provider selector, intake URLs, copy-ready snippets, delivery health). **[owner capture]**
8. Rovo agent answer citing evidence (action verified live via diagnostics; chat UI capture pending). **[owner capture]**
9. Optional gateway quick start (Docker Compose).
0. Demo control room (`demo/smartad-simulator.html`): billboard wall, PC campaign-app mock,
    customer-communications drafts — **captured headlessly 2026-12-13** in `listing/screenshots/`
    (`demo-billboard-wall.png`, `demo-pc-and-comms.png`, `demo-incidents.png`); app icon in
    `listing/icon-512.png` (+256/128). See `listing/README.md` for the remaining owner captures.
11. Inside Jira (owner captures 2026-12-13): workspace Overview, Tasks, Impact graph and a
    generated remediation description (`listing/screenshots/jira-*.jpg`) — now featured on the
    GitHub Pages site. Remaining owner captures: global page, project-tab fleet graph, issue
    panel, admin tabs, Rovo chat.

Also prepare: listing icon/logo, support contact, privacy policy, EULA/terms, DPA (if applicable),
data-retention/flow disclosure, and scope justifications above.

### Packaging & submission steps

There is no `forge package` command; a Forge Marketplace version is produced from the deployed app:

1. `cd app && npm run build:explorer && forge lint`
2. `forge deploy -e production --non-interactive` (the version Marketplace installs from)
3. In the Marketplace developer portal: create/select the SignalGraph listing, upload/select the
   production app version, add listing copy/assets (icon, screenshots, videos), pricing model,
   support/privacy/EULA URLs, then submit for review. The owner controls this step.
4. Evidence/config expectations: `forge eligibility -e production` currently reports only
   "webtrigger module that can egress data" — inherent to a webhook-intake product (Runs on Atlassian
   is an optional hosting program, not a listing prerequisite; do not claim RoA eligibility).
5. Dev-only surfaces must stay inert in production: the diagnostics web trigger only runs when the
   `SG_DIAGNOSTICS=1` environment variable is set (set on `development` only, never on production),
   and its response never includes source secrets. The in-app SmartAd simulator buttons are part of
   the shipped UI (evaluation/demo affordance) — reviewers should be told they seed clearly-labelled
   synthetic demo data on request only; nothing demo-seeds automatically on install.
6. Pricing decision (owner): Atlassian Marketplace paid listings are priced per user on paid tiers
   (free tier thresholds and Marketplace fees per current Partner Program terms — verify at
   submission). Suggested starting point to validate: free up to the standard small-team threshold
   for adoption, then a low per-user monthly price aimed at ops/field teams; support/implementation
   services for vertical rollouts (e.g. DOOH screens, IoT fleets) are a separate revenue line.

### Clean-tenant validation checklist (required before release)

- [x] Fresh install with required scopes on a second site (`sgraph`, same org) and diagnostics green.
- [x] Upgrade to latest; existing web-trigger URLs/data survived.
- [x] Uninstall from `sgraph`; installation removed (app data lifecycle still to confirm on a separate org).
- [x] Real Alertmanager webhook delivered (`AQF-65`); Grafana-signed payload delivered (`AQF-72`).
- [x] Signed gateway delivery to live Forge (`AQF-43`); gateway dead-letter/spool tested locally.
- [x] Routing rules + linked tasks + approval-gated task + duplicate reuse verified (SmartAd `SMAD-1`/`SMAD-4` screen incidents and follow-up tasks; recovery all-clear verified).
- [x] Group/watcher/skill assignment verified; optional availability-provider hook unit-tested.
- [ ] Authenticated browser pass: full-page workspace, routing admin, Rovo, keyboard/list view — payloads/APIs verified live throughout (incl. Rovo action 2026-12-13); owner browser pass still required.
- [x] Demo-page screenshots + app icon captured (`listing/`); Jira-UI screenshots still owner captures (headless blocked by running Chrome profile lock — see `listing/README.md` checklist).
- [ ] Separate-org clean install (owner action: needs a second Atlassian organisation). Same-org lifecycle re-verified 2026-12-13 on `sgraph`: fresh install empty → incident created (MOBL-17) → uninstall both products → reinstall starts empty (Forge wipes app storage; Jira issues remain in tenant).
- [x] Privacy/EULA/support drafts written from actual data handling (`PRIVACY.md`, `EULA.md`, `SUPPORT.md`) — **owner must review + fill [OWNER:] placeholders** (entity, contacts, retention commitments, governing law, pricing).
- [x] Confirm no secrets/customer payloads appear in logs or listing assets (diagnostics secret stripped + env-gated v6.41.0; screenshots contain demo data only).

### Privacy / data handling draft (owner must review)

- The app reads Jira issue/project/group/user metadata, optional Confluence runbook title/link, and
  optional Teamwork Graph team membership visible to the current user.
- Events, correlations, incidents, evidence, proposals, tasks and audit records are stored in Forge
  app storage for the installation. Admin-configured source secrets are stored in Forge storage and
  shown only at creation/rotation.
- The app does not store full HTTP response bodies, full headers, raw logs, secrets in logs, or
  vendor API keys. Monitor evidence is bounded/redacted; the optional gateway keeps dead-letter data
  local to the customer.
- Full-page reads and proposal/approval actions verify the signed-in user can view the issue.
- Owner must add: support contact, retention period, deletion process, subprocessors (Atlassian
  Forge only by default), data residency statement, and incident-response contact.

### EULA / DPA / support checklist (owner-provided)

- [ ] End-user terms or EULA approved.
- [ ] DPA data-processing terms approved (if required).
- [ ] Privacy policy URL and support URL/email added to the listing.
- [ ] Scope justifications above reviewed by the owner/legal.
- [ ] Screenshots/logo/final copy approved.
- [ ] Listing linked to the Forge app and distribution configuration confirmed.

### Go/no-go

| Gate | Status |
|---|---|
| Core intake/correlation/routing/dashboard/approvals | done, live dev verified |
| Provider adapters (Alertmanager/Grafana) | done: real Alertmanager `AQF-65`; Grafana protocol `AQF-72` |
| Full-page workspace | deployed + payload verified; authenticated browser pass pending (owner) |
| SmartAd demo + routing rules + follow-up tasks | done, live dev verified; per-screen ad schedules, recovery all-clear tasks |
| Gateway reliability/security | done; gateway→live Forge `AQF-43`; dead-letter replay CLI implemented + unit/local-stub tested, live-entry replay unexercised |
| Clean-tenant install/upgrade/uninstall | done on second site (same org) incl. 2026-12-13 uninstall-wipes-storage re-verification; separate-org pending (owner) |
| Task failure/concurrency harness | pure planner/executor tests; Forge-runtime/Jira integration harness pending |
| Availability | optional provider hook + round-robin; no on-call provider live-validated |
| Listing/privacy/EULA/support/screenshots | drafts + icon + demo screenshots done (`PRIVACY.md`/`EULA.md`/`SUPPORT.md`/`listing/`); owner review, Jira-UI screenshots, pricing decision pending |
| Owner go/no-go | pending |

Do not call the app Marketplace-ready until every pending gate is complete.
