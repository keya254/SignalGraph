# Marketplace listing assets

Prepared assets in this folder:

- `icon-512.png` (also 256/128) — SignalGraph app icon (navy tile, ascending signal nodes).
- `screenshots/demo-billboard-wall.png` — demo control-room billboard wall (20 screens playing).
- `screenshots/demo-pc-and-comms.png` — campaign-app PC mock + customer communications panel.
- `screenshots/demo-incidents.png` — sorted live incident cards from the demo page.

Still to capture **by the owner in an authenticated browser** (headless capture is blocked by the
running Chrome profile; these are the product-UI shots reviewers expect):

1. Apps → SignalGraph global page: Overview tab (KPI tiles, fleet health, compact incident cards).
2. SMAD project → SignalGraph tab: operations graph + fleet working green.
3. A Jira incident → SignalGraph Explorer panel (compact briefing) — showing "Open full incident".
4. Full-page workspace: Overview tab (AI briefing: confirmed facts vs possible causes, business
   impact, decision required), Impact graph tab, Tasks tab (follow-up tasks + ad-hoc remediation).
5. Integrations tab: sources table + copy-ready snippets; Automations tab: routing rules editor.
6. Rovo chat asking about an incident with cited evidence.

Capture at ≥1440px wide, hide notification trays, and avoid capturing secrets/tokens or customer
payloads. Suggested flow for a clean active-incident shot: demo page → "Take 2 screens down" →
open the new SMAD incident → workspace Overview/Graph tabs.
