import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deriveBriefing } from '../src/lib/briefing.mjs';

const node = (id, label, meta = {}) => ({ id, data: { label: `${label}\nstate · provenance`, meta } });

const aqf3 = {
  incident: {
    assetId: 'smartad-screen-01',
    summary: 'smartad-screen-01 (Kimathi Street, CBD) dark: no player heartbeat for 14 minutes, proof-of-play counters stalled',
    signalType: 'screen_heartbeat',
    severity: 'high',
    state: 'investigating',
    occurrenceCount: 1,
    firstSeen: '2026-12-12T11:41:02Z',
    lastSeen: '2026-12-12T11:41:02Z',
    teamRef: 'Field Operations',
    assigneeDisplayName: 'Kevin Campbell',
    ownerAccountId: '60ad35d906bf0c006a441102',
    assigneeGroup: 'sad-field-ops',
    skills: ['field service', 'displays'],
    watchers: [{ displayName: 'Max Taylor' }, { accountId: 'raw-id-should-not-show' }],
    ruleId: 'smartad-screen-down',
    slaDueAt: '2026-12-12T12:41:02Z',
    slaMinutes: 60,
  },
  correlation: { firstSeen: '2026-12-12T11:41:02Z', occurrenceCount: 1 },
  graph: {
    nodes: [
      node('incident', 'Incident: SMAD-1', { status: 'observed' }),
      node('service', 'Service (affected): smartad-screen-01', {
        health: 'down',
        teamRef: 'Field Operations',
        runbookPageId: '3473409',
        observationSummary: 'no heartbeat',
      }),
      node('impact-0', 'No signal: smartad-playout-scheduler (Playout Scheduling)', { teamRef: 'Playout Scheduling' }),
      node('impact-1', 'No signal: smartad-campaign-app (Platform Engineering)', { teamRef: 'Platform Engineering' }),
    ],
  },
  tasks: [
    { templateKey: 'restore-screen', summary: 'Restore screen display and player heartbeat', status: 'created', issueKey: 'SMAD-2', role: 'Field Operations' },
    { templateKey: 'prepare-advertiser-notice', summary: 'Prepare apology and make-good notice for affected advertisers', status: 'pending-approval', proposalId: 'prop-1', role: 'Marketing Communications', requiresApproval: true },
  ],
  demoScope: {
    scenarioLabel: 'Screen dark — Kimathi Street, CBD',
    screenLocation: 'Kimathi Street, CBD',
    expectedPlaysToday: 208,
    playsConfirmedToday: 0,
    billingExposure: 275000,
    currency: 'KES',
    adSchedule: [{ client: 'Zuri Bank', campaign: 'Savings Week', playsBookedToday: 96, valueKES: 145000, window: '06:00-22:00' }],
    note: 'Synthetic.',
  },
  now: Date.parse('2026-12-12T12:41:02Z'),
};

test('briefing explains the problem, affected chain, and owner from recorded facts', () => {
  const b = deriveBriefing(aqf3);
  assert.match(b.headline, /smartad-screen-01.*dark/);
  assert.equal(b.problem.health, 'down');
  assert.equal(b.problem.ageMinutes, 60);
  assert.equal(b.affected.direct.label, 'smartad-screen-01');
  // No impact assessment passed: downstream is neither claimed affected nor working.
  assert.deepEqual(b.affected.alsoSignalling, []);
  assert.deepEqual(b.affected.working, []);
  assert.equal(b.affected.downstreamCount, 0);
  assert.deepEqual(b.affected.scopeFacts.map((f) => f.key), ['billingExposure', 'expectedPlaysToday', 'playsConfirmedToday']);
  assert.equal(b.affected.adSchedule[0].campaign, 'Savings Week');
  assert.equal(b.affected.screenLocation, 'Kimathi Street, CBD');
  assert.equal(b.owner.name, 'Kevin Campbell');
  assert.equal(b.owner.unmapped, false);
  // Raw account IDs are never presented as people.
  assert.deepEqual(b.owner.watchers, ['Max Taylor']);
  assert.equal(b.inMotion[0].issueKey, 'SMAD-2');
  assert.equal(b.needsDecision[0].proposalId, 'prop-1');
  assert.deepEqual(b.timeline.map((t) => t.label), ['First signal', 'Latest signal', 'SLA due']);
});

test('start-here orders owner, decision, runbook, then downstream verification', () => {
  const b = deriveBriefing(aqf3);
  // SLA remains in Details/timeline; the closing verification step always keeps the last slot.
  assert.deepEqual(b.startHere.map((s) => s.kind), ['owner', 'approve', 'runbook', 'verify-downstream', 'verify-recovery']);
  assert.match(b.startHere[0].title, /Kevin Campbell/);
  assert.equal(b.startHere[1].action.type, 'approve-task');
  assert.match(b.startHere.find((s) => s.kind === 'verify-downstream')?.title || '', /Verify downstream/);
});

test('briefing separates confirmed facts from unconfirmed possible causes', () => {
  const b = deriveBriefing(aqf3);
  assert.ok(b.confirmedFacts.some((f) => /signalling \(screen heartbeat\)/.test(f)));
  assert.ok(b.confirmedFacts.some((f) => /0 of 208 scheduled plays confirmed/.test(f)));
  assert.ok(b.confirmedFacts.some((f) => /1 campaign.*96 booked plays/.test(f)));
  // A missing heartbeat is a hypothesis set, never a stated cause.
  assert.ok(b.possibleCauses.hypotheses.length >= 2);
  assert.match(b.possibleCauses.note, /not by itself distinguish/);
  assert.equal(b.businessImpact.campaigns, 1);
  assert.equal(b.businessImpact.playsBooked, 96);
  assert.equal(b.businessImpact.clientCount ?? b.businessImpact.clients, 1);
  assert.deepEqual(b.recommendedResponse.map((s) => s.kind), b.startHere.map((s) => s.kind));

  const recovered = deriveBriefing({ ...aqf3, incident: { ...aqf3.incident, state: 'recovered' } });
  assert.deepEqual(recovered.possibleCauses.hypotheses, []);
  assert.equal(recovered.businessImpact.ads[0].atRisk, false);
});

test('unmapped owner stays unmapped with an assign-owner first step (no guessed person)', () => {
  const b = deriveBriefing({
    incident: { assetId: 'mystery-svc', state: 'investigating', triage: true, ownerAccountId: 'raw-id-123', occurrenceCount: 3 },
    graph: { nodes: [node('service', 'Service (affected): mystery-svc', { health: 'unknown' })] },
    tasks: [],
    now: Date.now(),
  });
  assert.equal(b.owner.name, null);
  assert.equal(b.owner.unmapped, true);
  assert.equal(b.startHere[0].kind, 'assign-owner');
  assert.match(b.startHere[0].detail, /triage/);
  assert.equal(b.problem.assetId, 'mystery-svc');
});

test('failed tasks surface first; recovered incidents flip the closing step', () => {
  const b = deriveBriefing({
    ...aqf3,
    incident: { ...aqf3.incident, state: 'recovered' },
    tasks: [
      { templateKey: 'validate-readings', summary: 'Validate readings and replay missing data', status: 'failed', error: 'http_400' },
      ...aqf3.tasks,
    ],
  });
  assert.equal(b.startHere[0].kind, 'fix-failed');
  assert.match(b.startHere[0].detail, /http_400/);
  assert.equal(b.startHere.at(-1).kind, 'verify-recovery');
  assert.match(b.startHere.at(-1).title, /actually healthy/);
  assert.ok(b.startHere.length <= 5);
});

test('missing incident data degrades to unknowns, never fabricated facts', () => {
  const b = deriveBriefing({ graph: { nodes: [] }, tasks: [], now: Date.now() });
  assert.equal(b.problem.health, 'unknown');
  assert.equal(b.problem.assetId, null);
  assert.equal(b.affected.direct.label, null);
  assert.deepEqual(b.affected.alsoSignalling, []);
  assert.deepEqual(b.affected.noSignal, []);
  assert.equal(b.owner.unmapped, true);
});

test('assessed downstream services split into also-signalling, working, and no-signal', () => {
  const b = deriveBriefing({
    ...aqf3,
    impactAssessments: [
      { externalId: 'smartad-playout-scheduler', teamRef: 'Playout Scheduling', status: 'affected', health: 'degraded', signal: { incidentKey: 'SMAD-3', summary: 'scheduler errors' } },
      { externalId: 'smartad-screen-02', teamRef: 'Field Operations', status: 'working', health: 'healthy', signal: { incidentKey: 'SMAD-4' } },
      { externalId: 'smartad-campaign-app', teamRef: 'Platform Engineering', status: 'unknown', health: 'unknown', signal: null },
    ],
  });
  assert.deepEqual(b.affected.alsoSignalling.map((s) => s.label), ['smartad-playout-scheduler']);
  assert.equal(b.affected.alsoSignalling[0].incidentKey, 'SMAD-3');
  assert.deepEqual(b.affected.working.map((s) => s.label), ['smartad-screen-02']);
  assert.deepEqual(b.affected.noSignal.map((s) => s.label), ['smartad-campaign-app']);
  assert.equal(b.affected.downstreamCount, 3);
  const step = b.startHere.find((s) => s.kind === 'also-signalling');
  assert.ok(step, 'also-signalling step present');
  assert.match(step.title, /SMAD-3/);
  assert.equal(step.action.type, 'open-issue');
});
