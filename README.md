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

## Coming next — planned monitoring coverage (highlighted, not yet shipped)

Two additions we consider essential, and are highlighting now so the direction is clear. **Both are
planned, not implemented:** today only Prometheus Alertmanager, Grafana, normalized signed events and
the optional gateway probes are supported (see [Integrations-first onboarding](#integrations-first-onboarding)).
When they ship, they will follow the same model as everything above — signals collected over time →
pattern/trend detected → **one** SignalGraph incident (never a ticket per raw event) → ownership,
impact graph and report → approval-gated remediation for a human to approve.

### 1. Mobile app health — crashes, uninstalls and ratings trending down

For a company whose customers live in its mobile app, a single crash report is noise — a crash
spike on a new release, a rating sliding from 4.6 to 3.9, uninstalls climbing, is a product
emergency. Planned coverage:

- **Signals, collected over time from wherever the company can fetch them** — crash and ANR
  (app-not-responding) rates, affected app version / OS / device, top crash signatures; uninstall
  and session trends; store rating and review-score movement. Sources would be the company's
  existing crash/app-performance tooling and store reporting, forwarded as signed/provider events.
- **SignalGraph shows the trend, then raises one ticket.** Crash rate vs. its own recent baseline,
  split by version/platform, is plotted in the incident; when a threshold/break is detected,
  SignalGraph files one incident routed to the mobile team — with the trend chart, top crashes,
  affected version and quantified scope in the briefing, not a ticket per crash.
- **Remediation is proposed for approval.** Guided follow-up tasks (triage the top crash, hotfix or
  roll back the release, respond to the review trend) are created as today: auto tasks once, or an
  approval-gated proposal a human approves first. The incident clears only when monitoring shows
  the crash rate back to baseline on the fixed version — the same recovery-verified model as
  server incidents.

### 2. API & web under attack — request floods, brute force and suspicious traffic

When an API or web app is being flooded with requests, brute-forced, scraped or otherwise
targeted, the raw firehose (which IP? which endpoint? is it a spike or an attack?) is exactly what
no one has time to assemble by hand. Planned coverage:

- **Signals, collected over time** — request-rate surges and DDoS-like floods, authentication-
  failure / brute-force patterns, 4xx–5xx surges per endpoint, and WAF/CDN/firewall events,
  broken down by affected service, endpoint and source IP. Evidence stays bounded and redacted
  (IPs, endpoints, counts, timeline — never payloads, credentials or customer data).
- **SignalGraph plots what happened and which service was hit.** Repeated events correlate into
  one attack/flood incident per pattern, with a timeline graph of volume over time, the affected
  service/endpoint(s), and the source IPs driving it — routed to the platform/security owners
  from the service mapping (or triage, never a guessed owner).
- **Actions are proposed, a human approves, and a report is generated.** SignalGraph proposes
  concrete next steps as approval-gated tasks — e.g. block or rate-limit the offending IPs at the
  customer's WAF/CDN/firewall (executed by that customer's tooling once integrated, never
  automatically by SignalGraph), tighten a WAF/auth rule, or scale the affected service — and
  produces an incident report: what happened, what service was affected, which IPs/endpoints were
  involved, what was done, and the recommended way forward. Nothing blocks an IP without an
  explicit human approval, consistent with the existing approval model.

### Other essential monitoring on the same roadmap

| Area | Signals | Planned SignalGraph view | Status |
|---|---|---|---|
| Uptime, latency & error-rate SLOs | HTTP health, latency, 5xx rate, burn-rate alerting | Trend per service; incident when a SLO threshold breaks | Gateway `http_health` + Alertmanager/Grafana today; SLO/trend views planned |
| Web/API security hygiene | Expired/soon-expiring TLS certificates, missing security headers, exposed paths | Finding linked to the owning service/team | Basic hygiene checks in the gateway today; certificate-expiry coverage planned |
| CI/CD & dependencies | Failed pipelines, vulnerable/outdated dependencies | Finding/incident routed to the repo/service owner | Planned connectors (GitHub); version-drift check in the gateway today |
| Cloud & platform | CloudWatch/Datadog-style infra alerts, queue/storage saturation | One incident per service pattern, with runbook | Planned connectors |
| Application errors | Production exceptions/crashes aggregated by issue | Trend + affected release (feeds §1 above) | Planned connector (Sentry) |
| IoT / edge fleets | Heartbeat loss, stale telemetry, device cohorts offline | Fleet view + per-device incidents | Signed events/gateway today; MQTT planned |

---

## Golden demo

1. Open **Apps → SignalGraph** (Operations dashboard), or the **SignalGraph tab** on the SMAD project —
   it opens a pre-digested overview (what happened, what's affected, what's been done, the remedy per
   active incident). Task drag-management itself lives on Jira's native **Board** for the project
   (SMAD project → Board; Jira provisions the default To Do / In Progress / Done board on first visit).
2. Click **Send outage event** → an incident appears.
3. Click **Send 5 duplicate observations** → the same incident's count rises (one incident, N counted).
4. Open the incident in Jira → **SignalGraph Explorer**: briefing first (what happened / what's
   affected by each service's own signal / start-here steps), then the context graph (affected service
   → incident → configured owner/runbook; downstream services coloured by their own signal — affected,
   working, or no signal yet — with per-edge provenance/basis) and runbook evidence from Confluence.
5. **Propose remediation** → **Approve** → a linked remediation issue is created.
6. **Send recovery** → incident becomes `recovered` (a later stale "open" does not reopen it).

### Flagship demo: SmartAd Media — digital screens around Nairobi (synthetic)

The in-app **SmartAd Media demo (synthetic)** buttons seed `demo:true` SmartAd mappings and send
signed events through the real intake pipeline. SmartAd is a digital-out-of-home advertising company:

- Advertisers submit campaigns in the **SmartAd campaign app**; applications are assigned to reviewers
  who approve those meeting the criteria (16:9 ≤15s creative, rights cleared, budget funded, content
  compliant, valid flight dates) or deny with the specific reason so the customer can fix and resubmit.
- Approved ads are scheduled by the **playout scheduler** to **20 screens** around Nairobi, each with
  monitoring hardware reporting player heartbeat and **proof-of-play counts** (ads confirmed played).
- SignalGraph monitors all three: screen heartbeat/proof-of-play, campaign-app submission errors, and
  review-queue backlog (oldest waiting application vs SLA).

Flagship scenario — **2 screens down** (Kimathi Street CBD + Mombasa Road/Airport Rd): each screen gets
its own incident assigned to **Field Operations** (`sad-field-ops`), with auto tasks to restore the
screen and verify proof-of-play, and an approval-gated *“prepare apology and make-good notice”* for
**Marketing Communications** (`sad-marketing-comms`). Each incident’s briefing lists only the ads
scheduled on *that* screen today (client, campaign, booked plays, KES value) — the exact advertisers
to notify — while other screens/app status is shown honestly as working/no-signal from their own
signals. On recovery, Field Ops confirms the screen is live, proof-of-play reconciliation runs
automatically, and an approval-gated *“confirm to affected advertisers that the screen is restored”*
task is created for Marketing.

Scenarios: 2 screens down, recover both screens, campaign app errors, review backlog, playout
scheduler errors (+ recovery). Verified live on `one-atlas-fwzl.atlassian.net`: `SMAD-1`
(Kimathi Street, CBD) and `SMAD-4` (Mombasa Road) with restore/proof-of-play tasks and pending
advertiser-notice approvals; recovery created the all-clear and make-good reconciliation tasks (verified under the previous AQF keys; re-filed under SAD on project switch). Run it
from **Apps → SignalGraph → Operations → SmartAd Media demo** in the `SAD` project.

Set the Forge variable `SG_DEMO_RUNBOOK_PAGE_ID` to a Confluence page that exists on the target site
(default `3473409`). If the page is missing, runbook evidence is skipped rather than failing the incident.

---

## Architecture

SignalGraph has two deliberately separated parts. The Jira app is the control plane and source of truth. The optional Docker gateway is a customer-operated collector for teams that want SignalGraph to run its own scheduled checks. The product direction is to connect existing monitoring and security tools without requiring this gateway. **Prometheus Alertmanager and Grafana adapters are implemented** (`src/lib/providerEvents.mjs`, `src/lib/providerAuth.mjs`, provider web triggers); other vendor adapters are not yet shipped. The Forge intake also still accepts normalized SignalGraph events under its internal `X-SG-*` signing contract.

| Layer | Implementation |
|---|---|
| UI | Jira global page (UI Kit) dashboard; Custom UI (React Flow) issue-panel summary and dedicated full-page incident workspace via `jira:projectPage` |
| Runtime | Forge functions (Node 24), resolvers, web triggers |
| Queue/processing | Forge web trigger persists an inbox record and returns `202` after that durable write, then processes inline; a 5-minute scheduled trigger retries failed/interrupted events, dead-letters after 5 attempts, and the admin tab shows processing health + stuck events. Leases narrow (but KVS cannot atomically eliminate) concurrent races. |
| Storage | Forge KVS (`@forge/kvs`) with index keys (`src/lib/repo.js`) |
| Integrations | Jira REST v3, Confluence REST v2 (`@forge/api`) |
| AI | Native `rovo:agent` + `action` (no model API key) |
| Optional monitoring | `external/gateway`: Docker Compose service with HTTP health, npm dependency-version, and basic web-hygiene checks; durable spool/backoff/dead-letter, SSRF guards, signed outbound events, and no Jira/Rovo credentials |

The gateway is not required to install or use the Jira app. Prefer connecting existing uptime, CI, dependency, and security tools as event sources: Alertmanager and Grafana can post directly to the provider web triggers today. Run the gateway only when its built-in check set is useful; this avoids adding another service and deployment to every customer stack.

### Incident presentation: issue panel + full-page workspace

Both surfaces lead with a **briefing** (derived in `src/lib/briefing.mjs` from recorded facts only):
*What happened* (headline signal, service health, first/latest signal, correlated observation count),
*What's affected* (the directly-affected service, then downstream services classified by their own
fresh signals — also signalling / working / no signal yet — never assumed affected from the configured
chain alone; quantified scope tiles are labelled as demo scope), and *Start here* (numbered next steps: fix failed tasks, loop
in the configured owner/team or assign one in triage, decide approval-gated tasks, open the runbook,
check the next downstream link, mind the SLA, confirm recovery). Owner names are display names only —
raw account IDs are never shown — and follow-up tasks are cards with a clear approve/open action.

The issue panel stays a compact summary with an **Open full incident** action. The full-page
workspace is a Custom UI `jira:projectPage` (`signalgraph-incident-page`) opened at
`…/incident/<ISSUE-KEY>` via the Forge router; it fits the graph to the viewport (impacted services
are laid out as a readable snake chain), offers a fit-to-view control, node search, and a
keyboard-accessible list/table alternative. Clicking a node opens a drawer with its provenance, basis,
freshness, typed observation summary and recent bounded evidence.

Node health is derived from typed observations and shown separately from the incident lifecycle:
`healthy`, `degraded`, `down`, `stale`, `impacted` (inferred), or `unknown`. An HTTP status is shown
only when an HTTP check actually returned it; monitor errors are `down`; version drift/security
findings are `degraded`; telemetry older than 24h becomes `stale`. Missing telemetry is `unknown`, not
`down`, and an incident recovering does not prove the service is healthy. The incident node shows its
`open`/`recovered` lifecycle instead of a health value. Edges distinguish observed signals, configured
mappings, and inferred impact with provenance and last verification. Evidence and node details are
bounded and redacted; the resolver checks that the signed-in user can view the Jira issue before
returning data.

Live verification: app v6.27.0 deployed to the development environment; the explorer payload (including
the derived briefing, evidence-based impact assessment and snake-layout graph) was checked live for the
SmartAd screen incidents via diagnostics, and provider web-trigger endpoints respond correctly. A
browser pass of the new project-page navigation remains.

### Operations experience (professional redesign)

The global page and the project page share one navigation model and design language (Atlassian tokens:
primary `#1868DB`, text `#172B4D`, surface `#F7F8F9`, critical `#C9372C`, warning `#B65C02`, healthy
`#216E4E`, AI accent `#6554C0` used sparingly for the briefing, 8px card radius):

- **Global page tabs** — Overview (executive header, KPI tiles, fleet health, compact
  priority-ordered incident cards with a View-incident link; full explanations live in the workspace,
  not on the landing page), Incidents, Monitored assets, Dependency graph (evidence-based downstream
  status per incident), Integrations (connector catalogue: Grafana/Alertmanager/custom webhook and the
  optional gateway marked available; Uptime Kuma, GitHub, Sentry, Datadog, CloudWatch and MQTT marked
  planned — never presented as configurable), Automations (routing rules), Reports, and Settings
  (connect/setup guide). A heartbeat-watchdog policy simulator in Integrations illustrates how missed
  heartbeats convert to a detection window; SignalGraph itself confirms incidents only from signed
  open/recovered events, never from silence alone.
- **Project-page overview** — the same KPI tiles, fleet-health bar and compact cards, opening the
  dedicated workspace per incident.
- **Incident workspace tabs** — Overview / Impact graph / Tasks / Timeline / Evidence. The briefing
  separates **confirmed facts** from **possible causes (not confirmed)** — a missing heartbeat is
  presented as hypotheses (power, network, player), never as a diagnosis — followed by quantified
  business impact (campaigns/plays at risk on that asset), a recommended response, and a
  *Decision required* box for approval-gated work.
- **Honest metrics** — every number is derived in `src/lib/dashboardView.mjs` (pure, unit-tested)
  from recorded incidents/assets/tasks: fleet status from each asset's own latest incident (no signal
  = unknown, never healthy), business impact summed from recorded ad schedules, MTTR from recovered
  incidents' first→latest-signal durations. Availability and mean-time-to-detect are explicitly
  *not measured* (SignalGraph records incident signals, not continuous uptime) and are shown as such
  rather than estimated. Overview aggregates are visibility-filtered per issue in both resolvers, and
  the monitored-assets payload never includes raw owner account IDs. The project-page overview also
  carries an always-visible **operations graph** of every mapped asset (green working / amber degraded /
  red offline / grey unknown, configured-dependency arrows, click a red/amber asset to open its
  incident) and auto-refreshes silently (overview 15s, workspace 30s + manual Refresh) so fixes and new
  signals appear without reloading. Approval-gated tasks whose 15-minute proposal expired can be
  re-proposed from the workspace ("Create fresh proposal"); approvals dedupe by deterministic label
  before creating anything, so re-proposing/re-approving never duplicates tasks or remediations.
  Correlation is **episode-based**: a recovery closes an episode, and a newer failure afterwards files a
  *new* incident (episode-scoped label) instead of reopening the recovered one (stale opens at/before
  the recovery still collapse into the closed episode). Recovery-first healthy heartbeats are recorded
  in an asset heartbeat registry (no Jira issue created) and turn assets green in the fleet view for
  24h — the demo's "Simulate healthy fleet report" exercises exactly that path.
- **Always-on model** — SignalGraph is event-driven, not click-driven: intake/provider web triggers and
  the optional customer gateway deliver signed events 24/7 whether or not anyone has a page open;
  each accepted event is durably stored, processed inline, and retried by a 5-minute scheduled
  reconciler (dead-lettered after 5 attempts, visible in Integrations → Processing health). Forge apps
  are serverless, so there is no long-running process to keep alive — monitoring *is* the trigger
  pipeline plus the scheduled reconciler, and the UIs are read-from-store views over that processed
  state with silent auto-refresh (overview 15s, workspace 30s, "Live — updated HH:MM:SS" indicators)
  so changes land in open pages without reloads. The one piece that polls on a schedule inside a
  customer network is the optional gateway's own target checks.

### Integrations-first onboarding

The global page now has a **Integrations** tab for Jira administrators. It creates, rotates and
revokes sources (revealing each signing secret once), shows the intake URL and wire contract, sends
a signed test event through the real intake pipeline, and maps a service/asset to its environment,
Jira project/issue type, owner, team and Confluence runbook. Unmapped assets still go to triage.

First-wave direct connectors are implemented for **Prometheus Alertmanager** and **Grafana**. Each
has its own web trigger and verifier instead of reusing the `X-SG-*` contract: Alertmanager
authenticates with HTTP Bearer/basic credentials, while Grafana uses HMAC-SHA256 over the raw body
(optionally including a configured timestamp header). Grouped payloads become one canonical event per
alert, `firing` maps to `open`, `resolved` maps to `recovered`, and repeated deliveries are idempotent.
The admin tab shows the provider-specific URL, setup guidance, and a provider-aware signed test event.
These adapters are covered by fixture-based unit tests (`npm test`) and have been validated live: a
real Alertmanager webhook created `AQF-65` and a Grafana-signed payload created `AQF-72` on the demo
site (see `BUILD-PLAN.md` I6). They are not yet validated against a customer's own instance.

Additional providers remain planned: **Uptime Kuma**, **GitHub** CI/security events and **Sentry**.
Validate each vendor's exact notification path and entitlements before advertising direct support.
Planned monitoring *coverage* built on those sources — mobile crash/uninstall/rating trends and
API/web flood-and-attack correlation with generated reports and approval-gated response actions —
is highlighted in [Coming next](#coming-next--planned-monitoring-coverage-highlighted-not-yet-shipped).

All integrations normalize into SignalGraph's common event contract before correlation. Vendor
signatures and payloads are not interchangeable with SignalGraph's `X-SG-*` contract, so every direct
provider connector has its own verifier and mapper. The admin flow shows which path applies,
collects/rotates credentials securely, maps service and owner, sends a test, and shows last delivery.
The gateway remains an optional downloadable, customer-self-hosted option for its current probe checks;
no extra application SDK is required for standard alerts from supported providers.

Official references: [Alertmanager webhook receiver](https://prometheus.io/docs/alerting/latest/configuration/), [Grafana webhook notifications](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/integrations/webhook-notifier/), [Uptime Kuma](https://github.com/louislam/uptime-kuma), [GitHub webhook events](https://docs.github.com/en/webhooks/webhook-events-and-payloads), [GitHub signature validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [Dependabot alerts](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-alerts), and [Sentry webhooks](https://docs.sentry.io/integrations/integration-platform/webhooks/).

### Marketplace release target (not ready to upload yet)

Marketplace publication is a required product goal, not an optional stretch. A **release pack** is
drafted in [`SUBMISSION.md`](SUBMISSION.md#marketplace-release-pack-not-ready-to-upload): listing copy,
scope justifications, data-flow/trust boundary, retention/deletion notes, screenshot list, clean-tenant
checklist and a go/no-go table. Still required before upload: browser validation of the full-page
workspace, real-vendor delivery, clean-tenant install/upgrade/uninstall evidence, legal/support/
screenshot assets and the owner's go/no-go. The Jira app must work without a required Docker gateway
or separate SignalGraph-hosted service. Preparing the package does not publish it; the owner decides
when to submit.

Key modules:
- `src/lib/intake.js` — HMAC verify, skew, dedup, 202-after-durable, delivery health
- `src/lib/signing.js` — canonical prefix + constant-time compare
- `src/lib/processing.js` — fingerprint + occurrence counting + recovery guard
- `src/lib/routing.js` — Jira incident create/update, triage, runbook evidence
- `src/lib/approvals.js` — immutable proposal + atomic execute + issueLink
- `src/lib/inboxProcessing.js` — staged, resumable processing of an accepted inbox event
- `src/lib/reconcile.js` — inbox reconciliation + operator processing-health view
- `src/reconcile-trigger.js` — scheduled trigger that retries/dead-letters stuck events
- `src/lib/sources.js` — admin source/secret + service-mapping onboarding, signed test event
- `src/lib/authz.js` — Jira administrator check for onboarding mutations
- `src/lib/providerEvents.mjs` — pure Alertmanager/Grafana → canonical event normalizer
- `src/lib/providerAuth.mjs` — pure per-provider signature/auth verification
- `src/alertmanager-trigger.js`, `src/grafana-trigger.js` — provider web triggers
- `test/provider.test.mjs` — fixture tests for normalization + provider auth (`npm test`)
- `src/lib/routingRules.mjs` — pure rule matching, task templates, water demo rules
- `src/lib/routingConfig.js` — KVS routing-rule config + admin validation/seeding
- `src/lib/assignments.js` — Jira group member lookup, round-robin/availability assignee, watchers, skills/rationale
- `src/lib/availability.mjs` — pure availability-provider response filtering + rationale
- `src/lib/taskPlan.mjs` — pure task-plan dedupe/partial-failure/concurrency harness
- `src/lib/taskDistribution.js` — idempotent follow-up task creation + approval-gated proposals
- `src/lib/jiraIssues.js` — shared Jira issue create/link/find-by-label helpers
- `src/lib/nodeHealth.mjs` — pure typed-observation → node health/freshness derivation
- `src/lib/demoScope.mjs` — pure demo-scope aggregation from `demo:true` observations
- `src/lib/smartAdDemo.js` — synthetic SmartAd assets (20 Nairobi screens + campaign app + scheduler) + idempotent seed with legacy-demo purge
- `src/lib/explorer.js` — Incident Explorer view model (graph nodes/edges + evidence)
- `src/lib/briefing.mjs` — pure derivation of the briefing band (what happened / what's affected / start here + owner)
- `src/lib/simulator.js` — in-app signed-event simulator (generic outage + SmartAd scenarios)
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

### How incidents clear (monitoring-verified)

SignalGraph keeps monitoring in the background. A technical incident clears only when monitoring
confirms recovery: when the recovery signal arrives, SignalGraph transitions the Jira issue to Done
automatically; if a person marks Done first, the Jira Automation verification webhook
(`jira-transition`, shared-secret header `X-SignalGraph-Secret`) checks for the recovery signal and
reopens the issue with an explanatory comment when it has not arrived. Communication tasks are the
exception: SignalGraph cannot observe that a message was sent, so approving the task is the human
attestation that clears it. The global page's **Settings** tab walks through connecting
existing monitoring (Alertmanager/Grafana), IoT/screen hardware (forwarded signed events or the
optional gateway), app/API events, and the Jira Automation verification rule. A standalone demo
control page lives at `demo/smartad-simulator.html` (open the file in a browser to drive the SmartAd
scenarios on a projector screen: screens down/restore, campaign-app errors/recovery, review-queue
backlog/clearance and playout-scheduler errors/recovery — grouped by asset, with the live incident
cards sorted active-first, then severity, then most recent). The page is a visual control room: a
billboard wall of all 20 screens (playing/down/restoring animations synced to each button press), a PC
mock of the campaign app (submission errors, review-queue SLA breach and scheduler state animated),
pressed/restoring button feedback, and a customer-communications panel that drafts per-advertiser
offline notices when a screen goes down (and all-clear messages on restore) — every draft is editable
before copying/sending. The same grouped simulator lives at the
bottom of the global page's Overview tab.

### Admin onboarding (customer path)

Open **Apps → SignalGraph → Integrations** as a Jira administrator. Create a source, copy its
signing secret while it is shown (once), point the external sender at the displayed intake URL using
the wire contract, then map each service to its environment, Jira project/issue type, owner, team and
runbook. Use **Send signed test event** to validate end-to-end; the source row shows last-received
health and accepted count. Rotate leaks immediately; revoke disables the source.

### First-wave connectors (Prometheus Alertmanager, Grafana)

Create a source with provider `alertmanager` or `grafana`, then copy its secret once.

- **Alertmanager**: set the webhook receiver URL to the displayed Alertmanager URL plus
  `?source=<sourceId>` (for example via `webhook_configs[].url`). Add HTTP auth with
  `http_config.authorization.credentials` (Bearer) or `basic_auth` (password = source secret).
  Alertmanager does not sign payloads itself, so HTTP auth is required.
- **Grafana**: set the webhook contact-point URL to the displayed Grafana URL plus `?source=<sourceId>`.
  Enable **HMAC signature** with the source secret (default header `X-Grafana-Alerting-Signature`).
  If you configure a timestamp header in Grafana, set the same header name on the source. Do not put
  the secret in the URL.

**Send signed test event** uses the provider verifier and normalizer for provider sources, so it
exercises the real connector path. `npm test` runs fixture-based tests for grouped firing/resolved
payloads, stable event IDs, replay/stale handling, and both authentication schemes. Live validation
on the demo site is done (`AQF-65`, `AQF-72`); validate against your own Alertmanager/Grafana
instance before relying on these connectors in production.

For an existing development installation, create the provider web-trigger URLs once per site (a
fresh install normally creates them):

```bash
forge webtrigger create -f intake-alertmanager -e development -s <site>.atlassian.net -p Jira
forge webtrigger create -f intake-grafana -e development -s <site>.atlassian.net -p Jira
```

### Routing rules and follow-up tasks

Open **Apps → SignalGraph → Automations** (Routing rules) as a Jira administrator. Rules are JSON, stored in KVS,
and evaluated first enabled match by priority (then id):

```json
{
  "version": 1,
  "rules": [
    {
      "id": "critical-payments",
      "enabled": true,
      "priority": 10,
      "match": { "service": "payments-*", "environment": "production", "severityIn": ["critical"] },
      "route": {
        "projectKey": "MOBL",
        "teamRef": "Payments Operations",
        "assigneeGroup": "sg-payments-ops",
        "watcherGroups": ["sg-customer-support"],
        "skills": ["payments", "settlement"],
        "slaMinutes": 60
      },
      "tasks": [
        { "key": "mitigate", "summary": "Mitigate payments outage", "assigneeGroup": "sg-payments-ops", "skills": ["payments"] },
        { "key": "customer-comms", "summary": "Prepare customer communication", "assigneeGroup": "sg-customer-support", "requiresApproval": true }
      ]
    }
  ]
}
```

`service`/`source` support `*` globs. Omitted route fields fall back to the asset mapping; owners are
never guessed. `slaMinutes` is recorded on the incident with a computed SLA due time.

Assignment: set an explicit `ownerAccountId`/`ownerEmail`, or `assigneeGroup` to pick the next **human
member of that Jira group round-robin**. `watcherGroups`/`watcherEmails` add affected teammates as
watchers, and `skills` is recorded for Rovo/responders. Optional `SG_AVAILABILITY_URL` /
`SG_AVAILABILITY_TOKEN` can filter group members through an on-call/availability provider; when unset
or unavailable the deterministic group round-robin is used. Even with the hook, do not claim on-call
coverage unless the provider is verified. Rovo sees the assignee, team, skills, watchers and rationale
in its context action. The
demo seeds `sad-field-ops`, `sad-monitoring`, `sad-platform`, `sad-campaign-review` and
`sad-marketing-comms` groups (create them on your site and add team members) and assigns
incidents/tasks accordingly.

Task templates are capped at 10 per incident. Auto tasks are created once per incident/template using
a deterministic Jira label, so retries and duplicate observations reuse the existing issue instead of
creating another. Created tasks (auto, approval-gated, and generic remediations alike) carry a rich
description built from recorded context (`src/lib/taskDescription.mjs`): what happened (signal, severity,
first/latest signal, correlated observations, latest observation and quantified scope facts), the
affected asset (id, location, environment, booked ads where relevant), signal-specific *what to look
for* guidance, ownership/SLA/routing context, and how the work clears — display names only, never raw
account IDs. A template with `requiresApproval: true` (for tenant-facing or financial work)
creates an immutable proposal instead; the workspace shows **Follow-up tasks** with status, role and
rationale, and an **Approve & create** action for pending tasks. Rules may also declare
`tasksOnRecovery` templates, created only when the incident recovers (e.g. SmartAd's advertiser
all-clear). **Load SmartAd demo rules** seeds the SmartAd scenario rules without overwriting same-id
operator edits (legacy AquaFlow demo rules are purged on SmartAd seed).

Live verification: SmartAd screen incidents `SMAD-1`/`SMAD-4` created restore/proof-of-play tasks
(`SMAD-2`/`SMAD-3`, `SMAD-5`/`SMAD-6`) assigned to Ryan Lee (`sad-field-ops`) and Max Taylor
(`sad-monitoring`), incidents owned by Kevin Campbell (`sad-field-ops`), advertiser notices pending
for keya brian (`sad-marketing-comms`)
and pending all-clear tasks.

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

See [`external/gateway/README.md`](external/gateway/README.md). A customer needs a registered SignalGraph source ID, active key ID and base64 HMAC secret in the Forge app (create it in **Integrations**), plus the intake URL. The gateway persists events to a bounded spool before delivery, retries with backoff, dead-letters repeated failures, emits only state transitions plus a rate-limited heartbeat, and routes every target through an SSRF guard. Start with a non-production endpoint and conservative polling intervals. The gateway initiates outbound connections only and exposes no inbound port.

`npm run check`, `npm test` (config/SSRF/spool/state/backoff/delivery) and `npm run test:sign` pass locally. Docker Compose config, image build/start, and a local signed end-to-end delivery (including a restart retry with the same event ID) were validated on 2026-12-07, and delivery to the real deployed Forge intake was verified (`AQF-43`, 202).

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
- The demo site is `https://one-atlas-fwzl.atlassian.net` (`SMAD` — SmartAd Media — on the demo site; the old `AQF` project is closed); incidents such as `SMAD-1`/`SMAD-4` (two dark screens) are seeded by the in-app simulator.
- Source/secret and service-mapping onboarding is implemented for Jira administrators on the global
  page. Prometheus Alertmanager and Grafana adapters are implemented, unit-tested and deployed; the
  provider endpoints were verified live with a real Alertmanager webhook (`AQF-65`) and a
  Grafana-signed payload (`AQF-72`); gateway→live Forge delivery was also verified (`AQF-43`). The
  SmartAd demo (20 Nairobi screens, per-screen ad schedules), routing rules with recovery tasks,
  idempotent/approval-gated tasks and task partial-failure/concurrency harness are implemented and
  live/unit verified. Authenticated browser
  navigation and screenshots still need validation.
  Additional connectors remain planned. Task creation relies on deterministic-label dedupe rather
  than an atomic claim; the pure task planner has partial-failure/concurrency unit coverage
  (`npm test`, 43 tests), but a Forge-runtime/Jira integration harness is still pending.
  Assignment uses Jira group membership (requires `manage:jira-configuration`) with round-robin
  selection and watchers; an optional availability-provider hook can filter members, but no on-call
  provider has been live-validated. Marketplace upload is blocked on its release gate.
