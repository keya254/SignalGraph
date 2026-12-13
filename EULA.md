---
layout: default
title: SignalGraph Terms (EULA)
---

# SignalGraph — Terms of Service (EULA)

This End User License Agreement ("Agreement") is between you (the customer organisation
installing SignalGraph) and Brian Keya ("we"), for the SignalGraph
Atlassian Marketplace app (the "App").

## 1. What you get

- A non-exclusive, non-transferable licence to install and use the App in your Atlassian
  Cloud sites under the plan you purchase (or free tier, if offered), including the Forge
  app, in-product documentation, and the optional customer-operated Docker gateway code in
  this repository.
- The App turns alert events **you** configure (monitoring webhooks, signed API events, or
  the optional gateway) into Jira incidents, assignments, follow-up tasks, and approval-gated
  remediation proposals inside your tenant.

## 2. Your responsibilities

- You are responsible for the monitoring tools, credentials, and events you connect; only send
  events for systems you own or are authorised to monitor.
- Keep source secrets secret; rotate them if exposed. You are responsible for Jira/Confluence
  permissions in your tenant — SignalGraph checks the signed-in user's permissions but cannot
  grant access your Atlassian site denies.
- The optional gateway runs on your infrastructure at your risk: operate it per its README,
  keep its data directory and config (which include your source secret) protected, and do not
  expose it to untrusted networks.
- Demo/simulator features create clearly-labelled synthetic demo data on request. Review and
  clean demo data before production use. **Issues are created for current problems** —
  heartbeat-only healthy signals do not create incidents.

## 3. What the App is not

- Not a monitoring system, vulnerability scanner, SIEM, or Jira Service Management
  replacement. The gateway's checks are basic HTTP health, dependency-version comparison, and
  web-hygiene signals for triage — they do not determine exploitability or guarantee detection.
- Group/round-robin assignment is configured team assignment, **not** an on-call availability
  guarantee.
- AI/Rovo output is advisory: it cites evidence and proposes actions for human approval and
  never executes production changes. You remain responsible for approving actions.

## 4. Data

Processing is described in `PRIVACY.md`. Uninstalling removes the App's Forge app storage
(verified on a test installation); Jira issues created by the App remain in your Jira under
your retention policies.

## 5. Fees and support

SignalGraph is offered through the Atlassian Marketplace under the plan shown on its
Marketplace listing (including any free tier). Fees, taxes, and refunds are handled under
Marketplace terms for the plan you select.

Support is provided per `SUPPORT.md` and any paid support plan you purchase. Third-party
Atlassian services (Jira, Confluence, Rovo, Teamwork Graph) are governed by Atlassian's terms
and may not be available on every plan.

## 6. Warranty and liability

The App is provided "as is" without warranties of any kind, express or implied. To the
maximum extent permitted by applicable law, our total liability arising from the App is
limited to the fees paid for the App in the 12 months before the claim, and we are not liable
for indirect, incidental, or consequential damages.

## 7. Termination

You may uninstall at any time; licence rights end on uninstall or plan expiry. Provisions that
by nature should survive (liability, governing law) survive termination.

## 8. Governing law

These terms are governed by the laws of Kenya. Contact: brianosiemokeya@gmail.com.
