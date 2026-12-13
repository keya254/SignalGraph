# Marketplace listing assets

Prepared assets in this folder:

- `icon-512.png` (also 256/128) — SignalGraph app icon (navy tile, ascending signal nodes).
- `youtube-thumbnail-a.png` — YouTube thumbnail 1280×720: skyline dusk + "SOMETHING BROKE. NOW WHAT?" (recommended).
- `youtube-thumbnail-b.png` — alternate thumbnail: billboard wall + "30 ALERTS. 1 INCIDENT."
- `screenshots/demo-billboard-wall.png` — demo control-room billboard wall (20 screens playing).
- `screenshots/demo-pc-and-comms.png` — campaign-app PC mock + customer communications panel.
- `screenshots/demo-incidents.png` — sorted live incident cards from the demo page.
- `screenshots/jira-workspace-overview.jpg` — **owner capture (real Jira):** incident workspace
  Overview (briefing facts vs possible causes, recommended response, business impact, decision required).
- `screenshots/jira-workspace-tasks.jpg` — **owner capture:** Follow-up tasks (approval states,
  expired-proposal recovery, created tasks) + ad-hoc remediation card on a recovered incident.
- `screenshots/jira-impact-graph.jpg` — **owner capture:** impact graph (incident/service/owner/
  runbook/playing ads with provenance).
- `screenshots/jira-remediation-description.jpg` — **owner capture:** generated remediation issue
  detail in Jira list view showing the rich description (what happened / affected asset).

Still to capture **by the owner in an authenticated browser**:

1. Apps → SignalGraph global page: Overview tab (KPI tiles, fleet health, compact incident cards).
2. SMAD project → SignalGraph tab: operations graph + fleet working green.
3. A Jira incident → SignalGraph Explorer panel (compact briefing) — showing "Open full incident".
4. Integrations tab: sources table + copy-ready snippets; Automations tab: routing rules editor.
5. Rovo chat asking about an incident with cited evidence.

Capture at ≥1440px wide, hide notification trays, and avoid capturing secrets/tokens or customer
payloads. Suggested flow for a clean active-incident shot: demo page → "Take 2 screens down" →
open the new SMAD incident → workspace Overview/Graph tabs.
