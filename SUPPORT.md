---
layout: default
title: SignalGraph Support
---

# SignalGraph — Support

## Get help

- **Support email:** brianosiemokeya@gmail.com
- **Website:** https://www.briankeya.tech
- **Documentation:** `README.md` (setup, architecture, security model, gateway quick start),
  `SUBMISSION.md` (release pack, scope justifications, data flow)
- **In-product guidance:** Apps → SignalGraph → **Integrations** (copy-ready Alertmanager /
  Grafana / signed-API / gateway snippets, test event, mappings incl. bulk import),
  **Automations** (routing rules), **Settings** (connect & setup walkthrough)

## Before you report a bug

1. **Send a signed test event** (Integrations tab) — it exercises the real verifier and
   normaliser for your provider. Note the result and the source row's last-received health.
2. Check **Integrations → Processing health** for stuck/dead-lettered events.
3. For an incident, open it in Jira → **SignalGraph Explorer** and note the incident key,
   affected asset, and what the briefing/evidence shows. Never paste source secrets, tokens,
   or customer payloads into a support request.

## Security reports

Report suspected vulnerabilities privately to brianosiemokeya@gmail.com — do not open public
issues with exploit details. Rotate any source secret immediately if you suspect exposure
(Integrations tab → Rotate), then notify us.

## Response targets

Support is provided by Brian Keya via email on a best-effort basis. No response-time SLA is
implied for the free tier; any paid support commitments are agreed separately.

## Compatibility

SignalGraph targets **Jira Cloud** (Forge). Alertmanager and Grafana adapters are implemented
and tested with real deliveries; other providers (Uptime Kuma, GitHub, Sentry, Datadog,
CloudWatch, MQTT) are planned and are labelled as such in-product until validated — if your
tool isn't listed as available, forward signed events via API/gateway today or contact us.
Teamwork Graph enrichment is optional and falls back to the labelled local mapping when
unavailable. Highlighted planned coverage — mobile crash/uninstall/rating trend monitoring and
API/web flood-and-attack correlation with incident reports and approval-gated response actions
(see `README.md` "Coming next") — is **not yet supported**; please don't file bug reports against
it as if it were shipped.
