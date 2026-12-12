import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deriveBriefing } from '../src/lib/briefing.mjs';

const node = (id, label, meta = {}) => ({ id, data: { label: `${label}\nstate · provenance`, meta } });

const aqf3 = {
  incident: {
    assetId: 'aquaflow-meter-cohort-7',
    summary: 'AquaFlow meter cohort 7 offline: no readings received',
    signalType: 'device_telemetry',
    severity: 'high',
    state: 'investigating',
    occurrenceCount: 1,
    firstSeen: '2026-12-07T20:41:02Z',
    lastSeen: '2026-12-07T20:41:02Z',
    teamRef: 'Meter Operations',
    assigneeDisplayName: 'Kevin Campbell',
    ownerAccountId: '60ad35d906bf0c006a441102',
    assigneeGroup: 'aqf-iot',
    skills: ['iot', 'smart meters'],
    watchers: [{ displayName: 'Max Taylor' }, { accountId: 'raw-id-should-not-show' }],
    ruleId: 'aquaflow-meter-path',
    slaDueAt: '2026-12-07T21:41:02Z',
    slaMinutes: 60,
  },
  correlation: { firstSeen: '2026-12-07T20:41:02Z', occurrenceCount: 1 },
  graph: {
    nodes: [
      node('incident', 'Incident: AQF-3', { status: 'observed' }),
      node('service', 'Service (affected): aquaflow-meter-cohort-7', {
        health: 'down',
        teamRef: 'Meter Operations',
        runbookPageId: '3473409',
        observationSummary: 'no readings',
      }),
      node('impact-0', 'Potentially affected: aquaflow-field-hardware (Field Hardware)', { teamRef: 'Field Hardware' }),
      node('impact-1', 'Potentially affected: aquaflow-iot-gateway (IoT Platform)', { teamRef: 'IoT Platform' }),
    ],
  },
  tasks: [
    { templateKey: 'restore-connectivity', summary: 'Restore smart-meter cohort connectivity', status: 'created', issueKey: 'AQF-4', role: 'Meter Operations' },
    { templateKey: 'tenant-communication', summary: 'Prepare AquaFlow tenant communication', status: 'pending-approval', proposalId: 'prop-1', role: 'Customer Care', requiresApproval: true },
  ],
  demoScope: { scenarioLabel: 'Lost meter cohort', affectedMeters: 1240, affectedAccounts: 1180, billingExposure: 42300, currency: 'USD', note: 'Synthetic.' },
  now: Date.parse('2026-12-07T21:41:02Z'),
};

test('briefing explains the problem, affected chain, and owner from recorded facts', () => {
  const b = deriveBriefing(aqf3);
  assert.equal(b.headline, 'AquaFlow meter cohort 7 offline: no readings received');
  assert.equal(b.problem.health, 'down');
  assert.equal(b.problem.ageMinutes, 60);
  assert.equal(b.affected.direct.label, 'aquaflow-meter-cohort-7');
  // No impact assessment passed: downstream is neither claimed affected nor working.
  assert.deepEqual(b.affected.alsoSignalling, []);
  assert.deepEqual(b.affected.working, []);
  assert.equal(b.affected.downstreamCount, 0);
  assert.deepEqual(b.affected.scopeFacts.map((f) => f.key), ['affectedMeters', 'affectedAccounts', 'billingExposure']);
  assert.equal(b.owner.name, 'Kevin Campbell');
  assert.equal(b.owner.unmapped, false);
  // Raw account IDs are never presented as people.
  assert.deepEqual(b.owner.watchers, ['Max Taylor']);
  assert.equal(b.inMotion[0].issueKey, 'AQF-4');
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
      { externalId: 'aquaflow-field-hardware', teamRef: 'Field Hardware', status: 'affected', health: 'degraded', signal: { incidentKey: 'AQF-11', summary: 'hardware degraded' } },
      { externalId: 'aquaflow-iot-gateway', teamRef: 'IoT Connectivity', status: 'working', health: 'healthy', signal: { incidentKey: 'AQF-17' } },
      { externalId: 'aquaflow-billing-run', teamRef: 'Billing Operations', status: 'unknown', health: 'unknown', signal: null },
    ],
  });
  assert.deepEqual(b.affected.alsoSignalling.map((s) => s.label), ['aquaflow-field-hardware']);
  assert.equal(b.affected.alsoSignalling[0].incidentKey, 'AQF-11');
  assert.deepEqual(b.affected.working.map((s) => s.label), ['aquaflow-iot-gateway']);
  assert.deepEqual(b.affected.noSignal.map((s) => s.label), ['aquaflow-billing-run']);
  assert.equal(b.affected.downstreamCount, 3);
  const step = b.startHere.find((s) => s.kind === 'also-signalling');
  assert.ok(step, 'also-signalling step present');
  assert.match(step.title, /AQF-11/);
  assert.equal(step.action.type, 'open-issue');
});
