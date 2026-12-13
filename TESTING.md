---
layout: default
title: SignalGraph — Testing Instructions for Judges
---

# SignalGraph — Testing Instructions for Judges

**No credentials are required or shared.** SignalGraph runs entirely inside your own Atlassian
site using your Atlassian account. There is no test account, API token, or secret for you to
enter — the only thing you need is the installation link (sent by the author) and a Jira Cloud
site where you are an **admin**. Everything else is generated inside your tenant during the
steps below.

Estimated time: **~5 minutes** for the quick smoke test, **~15 minutes** for the full demo.

---

## Prerequisites

1. An Atlassian Cloud account able to log in to a Jira Cloud site.
2. **Site-admin access** to that Jira site (the installation link only works for site admins).
3. Browser only — no software to install. (Confluence on the same site is optional; see Step 0.3.)

## Step 0 — One-time setup for the full SmartAd demo path

*Skip this step entirely if you only want the 5-minute smoke test (Path A below).*

1. **Create a Jira Software project with the key `SMAD`.**
   The SmartAd demo mappings file incidents into project `SMAD`. If that project does not exist,
   screen incidents cannot be filed. Any Jira Software project template works.
2. **(Optional, for realistic assignment) Create these Jira groups and add yourself/a member:**
   `sad-field-ops`, `sad-monitoring`, `sad-platform`, `sad-campaign-review`, `sad-marketing-comms`
   (Jira admin → Groups). If the groups don't exist, incidents/tasks are still created — they are
   simply unassigned. Nothing errors.
3. **(Optional) Confluence:** if the same site has Confluence, runbook evidence attaches
   automatically when a runbook page is mapped. Without Confluence it is skipped silently.
   The demo's default runbook page ID (`3473409`) won't exist on your site — that's expected;
   map your own page ID later under Integrations → Service mappings if you wish.

## Step 1 — Install

Open the **installation link** sent by the author, sign in, choose your Jira site, and install
SignalGraph (Jira is the required product; approve the requested scopes). Confluence is not
required for the app to work.

## Path A — 5-minute smoke test (no setup beyond Step 1)

1. In Jira go to **Apps → SignalGraph** (global page, Overview tab).
2. Scroll to **Demo simulator → Generic API demo** and press **Send outage event**.
3. **Expected:** an incident is filed into your first Software project (triage routing, no
   guessed owner), with SignalGraph evidence attached. Open it → **SignalGraph Explorer** panel
   → **Open full incident** to see the workspace (briefing, tasks, graph).
4. Back in the simulator press **Send recovery**. **Expected:** the incident and its technical
   tasks transition to **Done** automatically, with a SignalGraph comment explaining the
   verified recovery.

## Path B — Full SmartAd demo (recommended, needs Step 0)

1. **Apps → SignalGraph → Overview → Demo simulator → Load demo mappings.**
   Seeds SmartAd assets (20 Nairobi screens + campaign app + scheduler), mappings and routing
   rules into your tenant. This is on-demand only — nothing is seeded automatically at install.
2. Press **2 screens down (CBD + Airport Rd)**.
   **Expected:** two incidents filed in `SMAD` (Kimathi Street + Mombasa Road), auto-assigned
   to Field Operations if the groups exist, each with restore/proof-of-play tasks created and an
   advertiser-notice task **pending your approval**. The Overview shows 6 campaigns / 480 plays
   at risk. (`demo/smartad-simulator.html` in the repo shows the same story as a billboard wall
   with animated screens and generated customer-message drafts.)
3. Open either incident → **SignalGraph Explorer → Open full incident**.
   Tour the tabs:
   - **Overview:** confirmed facts vs unconfirmed possible causes, business impact
     (campaigns/plays at risk), recommended response, and a **Decision required** box.
   - **Tasks:** approve the advertiser-notice task (**Approve & create**). Proposals expire after
     15 minutes — if yours shows "Proposal expired", click **Create fresh proposal** first,
     then approve. The card flips to **Created** with an Open button; duplicates cannot be
     created (deterministic labels are checked first).
   - **Impact graph:** click any node for health, provenance, basis and freshness.
   - **Evidence / Timeline:** why SignalGraph believes what it shows.
4. Back in the simulator press **Recover both screens**.
   **Expected:** both incidents verify recovery and **auto-close to Done**; technical tasks
   auto-close with an explanatory comment; recovery-only tasks (make-good reconciliation,
   advertiser all-clear) appear for human follow-through.
5. Press **Simulate healthy fleet report**, then open the SMAD project's **SignalGraph** page.
   **Expected:** operations graph shows all 22 assets working/green. (Assets that have never
   reported show grey "unknown" by design — absence of signal is never presented as healthy.)

## Integrations path (optional)

In **Apps → SignalGraph → Integrations** (Jira admin required):

1. Create a source with provider `alertmanager`, `grafana`, or generic. **Copy the secret shown
   once** — it is never displayed again.
2. Copy the provider URL/snippet shown in-app (Alertmanager YAML, Grafana contact point) into
   your tool, using that secret for its auth/HMAC setting.
3. Map your service (bulk JSON import is supported) to project/owner/team/runbook.
4. Press **Send signed test event** — it exercises the real verifier end-to-end without needing
   the external tool running.

The optional Docker gateway (`external/gateway/` in the repo) is **not** required to test
anything above; it exists for customers who want SignalGraph-side probes on private networks.

## Expected results checklist

- [ ] Install completes with Jira only (Confluence optional)
- [ ] Generic outage files one incident; recovery auto-closes it + technical tasks
- [ ] SmartAd: 2 incidents, 4 auto tasks, 2 approval-gated tasks after "2 screens down"
- [ ] Approving a task creates exactly one linked Jira issue (re-approving cannot duplicate)
- [ ] Workspace shows facts vs hypotheses clearly separated — no invented causes or owners
- [ ] Fleet/graph reflects each asset's own latest signal; no-signal assets stay "unknown"

## Troubleshooting

- **SmartAd incidents never appear:** the `SMAD` project from Step 0.1 is missing — create it, then re-press the button.
- **Tasks show "unassigned":** the `sad-*` groups from Step 0.2 don't exist on your site. Create them and add members; already-created tasks keep their state.
- **"Proposal expired":** proposals live 15 minutes by design. Use **Create fresh proposal**, then approve.
- **No runbook evidence:** expected without Confluence/a mapped page — everything else works.
- **Rovo agent unavailable:** Rovo must be enabled on your site; the core app does not depend on it.

## Cleanup

Uninstalling SignalGraph removes its stored app data (verified: reinstall starts empty). Jira
issues created during testing remain in your Jira as ordinary issues — delete the `SMAD`
project to remove demo data entirely.
