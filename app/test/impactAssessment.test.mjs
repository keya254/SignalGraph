import { test } from 'node:test';
import assert from 'node:assert/strict';

import { assessServices, summarizeImpact } from '../src/lib/impactAssessment.mjs';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const fresh = '2026-12-12T11:00:00Z';
const stale = '2026-12-07T20:41:02Z'; // >24h before NOW

const assets = [
  { externalId: 'smartad-screen-01', teamRef: 'Field Operations' },
  { externalId: 'smartad-screen-02', teamRef: 'Field Operations' },
  { externalId: 'smartad-playout-scheduler', teamRef: 'Playout Scheduling' },
  { externalId: 'smartad-campaign-app', teamRef: 'Platform Engineering' },
];

const incidents = [
  { key: 'AQF-3', assetId: 'smartad-screen-11', state: 'investigating', lastSeen: fresh },
  { key: 'AQF-12', assetId: 'smartad-screen-01', state: 'investigating', summary: 'screen dark in CBD', severity: 'high', lastSeen: fresh },
  { key: 'AQF-18', assetId: 'smartad-screen-02', state: 'recovered', summary: 'Recovered: screen heartbeat resumed', lastSeen: fresh },
  { key: 'AQF-99', assetId: 'smartad-campaign-app', state: 'investigating', summary: 'submission errors', lastSeen: stale },
];

test('downstream services are classified from their own fresh signals only', () => {
  const out = assessServices({ incident: incidents[0], impactedAssets: assets, incidents, now: NOW });
  assert.deepEqual(out.map((a) => [a.externalId, a.status]), [
    ['smartad-screen-01', 'affected'],
    ['smartad-screen-02', 'working'],
    ['smartad-playout-scheduler', 'unknown'],
    ['smartad-campaign-app', 'unknown'],
  ]);
  assert.equal(out[0].signal.incidentKey, 'AQF-12');
  assert.match(out[0].basis, /own open incident AQF-12/);
  assert.equal(out[1].signal.incidentKey, 'AQF-18');
  assert.equal(out[1].health, 'healthy');
  assert.match(out[2].basis, /not observed affected/);
  assert.match(out[3].basis, /stale/);
  const sum = summarizeImpact(out);
  assert.deepEqual(sum.counts, { affected: 1, working: 1, unknown: 2, total: 4 });
});

test('the current incident itself is never counted as downstream evidence', () => {
  const out = assessServices({
    incident: { key: 'AQF-3', assetId: 'svc-a' },
    impactedAssets: [{ externalId: 'svc-a' }],
    incidents: [{ key: 'AQF-3', assetId: 'svc-a', state: 'investigating', lastSeen: fresh }],
    now: NOW,
  });
  assert.equal(out[0].status, 'unknown');
});

test('no incidents at all means every downstream service is unknown, not affected', () => {
  const out = assessServices({ incident: { key: 'X-1' }, impactedAssets: assets, incidents: [], now: NOW });
  assert.ok(out.every((a) => a.status === 'unknown' && a.health === 'unknown' && a.signal === null));
});
