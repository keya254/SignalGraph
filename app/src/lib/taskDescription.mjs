// Pure builder for rich follow-up task / remediation descriptions (ADF).
//
// A created Jira task should carry the context SignalGraph already has —
// what happened, which asset is affected, and what to look for — instead of
// a bare summary line. Everything interpolated here comes from recorded
// incident/evidence facts; display names only, never raw account IDs.
// Bounded and deterministic so it is unit-testable without Forge runtime.

const clean = (v, max = 300) =>
  typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-US') : null);

const text = (t) => ({ type: 'text', text: t });
const para = (t) => ({ type: 'paragraph', content: [text(t)] });
const heading = (t) => ({ type: 'heading', attrs: { level: 3 }, content: [text(t)] });
const bullets = (items) => ({
  type: 'bulletList',
  content: items.filter(Boolean).map((item) => ({ type: 'listItem', content: [para(item)] })),
});

function fmtFact(fact) {
  if (!fact || fact.value == null) return null;
  const value = typeof fact.value === 'number' ? fact.value.toLocaleString('en-US') : String(fact.value);
  const symbols = { USD: '$', EUR: '€', GBP: '£' };
  if (symbols[fact.unit]) return `${fact.label}: ${symbols[fact.unit]}${value}`;
  if (fact.key === 'billingExposure' && fact.unit) return `${fact.label}: ${fact.unit} ${value}`;
  if (fact.unit === 'm' || fact.unit === '%') return `${fact.label}: ${value}${fact.unit}`;
  return fact.unit ? `${fact.label}: ${value} ${fact.unit}` : `${fact.label}: ${value}`;
}

function lookForItems({ incident, assetLocation, evidence }) {
  const hay = `${incident.signalType || ''} ${incident.summary || ''}`.toLowerCase();
  const items = [];
  if (/heartbeat|screen|display|player/.test(hay)) {
    items.push(
      `Check power and network connectivity${assetLocation ? ` at ${assetLocation}` : ''} — a missing heartbeat alone does not prove power loss.`
    );
    items.push('Confirm the media player heartbeat has resumed in monitoring.');
    if (evidence.expectedPlaysToday != null) {
      items.push(
        `Verify proof-of-play is increasing again (booked today: ${num(evidence.expectedPlaysToday) ?? evidence.expectedPlaysToday} plays, confirmed: ${num(evidence.playsConfirmedToday ?? 0) ?? 0}).`
      );
    }
  } else if (/scheduler/.test(hay)) {
    items.push('Check the playout scheduler service/process and its playlist-push path to the screens.');
    items.push('Confirm screens have received the latest playlist — stale content means the push failed, not the screens.');
  } else if (/review|backlog/.test(hay)) {
    items.push('Work the review queue oldest-first against the approval criteria; deny with the specific reason so applicants can fix and resubmit.');
    items.push('Check reviewer capacity/assignment if the oldest application keeps breaching its SLA.');
  } else if (/application|submission|api|http|checkout|payment/.test(hay)) {
    items.push('Check the application/API error rate and the failing endpoint in monitoring.');
    items.push('Confirm submissions/payments are flowing again end-to-end, not just that the error stopped.');
  } else {
    items.push('Start from the evidence on the linked incident, then work from the asset\u2019s own monitoring signals.');
  }
  items.push('Open the linked incident in SignalGraph Explorer for the briefing, impact graph and per-item evidence provenance.');
  return items;
}

export function buildTaskDescriptionAdf({
  incident,
  taskSummary,
  instructions = null,
  requiresApproval = false,
  proposalId = null,
  assigneeDisplayName = null,
  teamRef = null,
  assetLocation = null,
  environment = null,
  evidence = {},
} = {}) {
  const inc = incident || {};
  const content = [];

  content.push(para(`${clean(taskSummary) || 'Follow-up task'} — for incident ${inc.key || 'SignalGraph incident'}.`));

  const happened = [];
  if (clean(inc.summary)) happened.push(clean(inc.summary));
  if (inc.signalType) happened.push(`Signal: ${String(inc.signalType).replace(/_/g, ' ')}${inc.severity ? ` · Severity: ${inc.severity}` : ''}`);
  if (inc.firstSeen) happened.push(`First signal: ${inc.firstSeen}${inc.lastSeen && inc.lastSeen !== inc.firstSeen ? ` · Latest signal: ${inc.lastSeen}` : ''}`);
  if (inc.occurrenceCount != null) happened.push(`${inc.occurrenceCount} correlated observation${inc.occurrenceCount === 1 ? '' : 's'} (exact retries are not double-counted)`);
  if (evidence.observationSummary) happened.push(`Latest observation: ${clean(evidence.observationSummary)}`);
  if (evidence.health) happened.push(`Service health from observations: ${evidence.health}${evidence.observedStatus != null ? ` (HTTP ${evidence.observedStatus})` : ''}`);
  (evidence.facts || []).forEach((fact) => {
    const line = fmtFact(fact);
    if (line) happened.push(line);
  });
  content.push(heading('What happened'));
  content.push(bullets(happened.length ? happened : ['SignalGraph recorded a signal on this asset — see the linked incident for evidence.']));

  const assetBits = [];
  if (inc.assetId) assetBits.push(`Asset: ${inc.assetId}${assetLocation ? ` (${clean(assetLocation)})` : ''}`);
  if (environment) assetBits.push(`Environment: ${environment}`);
  if (evidence.adSchedule && evidence.adSchedule.length) {
    evidence.adSchedule.slice(0, 8).forEach((ad) => {
      assetBits.push(
        `Booked on this asset today: ${clean(ad.campaign) || 'Campaign'} (${clean(ad.client) || 'client'}) — ${num(ad.playsBookedToday) ?? ad.playsBookedToday ?? '?'} plays${ad.window ? ` · ${ad.window}` : ''}`
      );
    });
  }
  content.push(heading('Affected asset'));
  content.push(bullets(assetBits.length ? assetBits : ['See the linked incident for the affected asset.']));

  content.push(heading('What to look for'));
  content.push(bullets(lookForItems({ incident: inc, assetLocation: clean(assetLocation), evidence })));

  const instructionsText = clean(instructions);
  const extra = instructionsText && instructionsText !== clean(taskSummary) ? instructionsText : null;
  if (extra) {
    content.push(heading('Task instructions'));
    content.push(para(extra));
  }

  const context = [];
  if (assigneeDisplayName) context.push(`Assigned to: ${clean(assigneeDisplayName)}`);
  if (teamRef) context.push(`Owning team: ${clean(teamRef)}`);
  if (inc.slaDueAt) context.push(`Response SLA due: ${inc.slaDueAt}${inc.slaMinutes != null ? ` (${inc.slaMinutes}-minute target)` : ''}`);
  if (inc.ruleId) context.push(`Routing rule: ${inc.ruleId}`);
  context.push(`Linked incident: ${inc.key || 'SignalGraph incident'} — open it in Jira and use the SignalGraph Explorer panel for the full briefing.`);
  if (requiresApproval) {
    context.push(`Created after human approval${proposalId ? ` of proposal ${proposalId}` : ''} — approval is the attestation for communication-type tasks.`);
  }
  content.push(heading('Context & ownership'));
  content.push(bullets(context));

  content.push(heading('How this clears'));
  content.push(
    para(
      'Technical incidents clear only when monitoring confirms recovery (a recovery signal arrives; a premature Done will be reopened by verification). Communication tasks clear when approved as sent.'
    )
  );

  return { type: 'doc', version: 1, content };
}
