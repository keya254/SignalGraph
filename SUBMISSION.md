# SignalGraph — Codegeist 2026 submission kit

**Category:** Apps for Software Teams
**Tagline:** From signal to context. From context to action.
**Repo:** https://github.com/keya254/SignalGraph
**App:** Forge app `signalgraph` (`cfc29081-e319-4da1-9121-0c2ea0db69bf`)
**Demo site:** https://one-atlas-flrh.atlassian.net (90-day provisioned, expires 2027-03-07)

---

## Short description (Devpost summary)

SignalGraph turns noisy operational signals (monitoring, CI, scanners, IoT) into accountable
work inside Jira. A signed web trigger authenticates and deduplicates events, correlates them into
a single incident while counting distinct observations, and routes it by ownership (with a triage
fallback that never guesses an owner). Responders investigate in a React Flow context graph with
per-node provenance and Confluence runbook evidence, then approve an immutable, hashed remediation
that is created and linked in Jira. A native Rovo agent ("SignalGraph Ops Analyst") cites evidence
and proposes actions — a human always approves. Forge is the Jira control plane. Provider-specific
connectors are a planned direction, not currently shipped; today the app accepts normalized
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
3. Open the incident issue → **SignalGraph Explorer** panel: React Flow context graph
   (service → owner → incident → runbook → release) with provenance and Confluence runbook evidence.
4. **Propose remediation** → **Approve** → a linked remediation issue is created (replay-safe).
5. In Rovo **Chat**, pick **SignalGraph Ops Analyst** → "Investigate MOBL-62".

---

## Video script (< 5 minutes)

| Time | Beat | On screen | Say |
|---|---|---|---|
| 0:00 | Problem | Dashboard, a noisy signal list | "Ops teams drown in duplicate alerts and lose ownership context. SignalGraph turns signals into accountable work inside Jira." |
| 0:25 | Setup | Repo + app manifest; Apps → SignalGraph | "Forge is the Jira control plane. Provider adapters are planned; the optional self-hosted gateway adds basic checks today." |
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
- The demo's simulator is implemented; provider-specific connectors and customer self-service
  source/mapping setup are planned, not yet implemented.
- The current impact graph is shown in the Jira issue panel with mapped relationships; a full-page
  graph with live node status/details, the water-utility propagation demo, and configurable
  multi-team task-distribution rules are planned, not implemented.
- The Docker gateway is optional and its `security_scan` is basic web hygiene, not breach detection
  or a full vulnerability scanner. It has not yet passed a Docker runtime/end-to-end validation.
- Marketplace publication is the required distribution target, but the app is not ready to upload or
  submit until customer onboarding, first-wave integrations, security/listing assets, and clean-tenant
  installation/upgrade/uninstall checks pass. The gateway is not a Marketplace prerequisite.
