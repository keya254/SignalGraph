import { test } from 'node:test';
import assert from 'node:assert/strict';

import { assessServices, summarizeImpact } from '../src/lib/impactAssessment.mjs';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const fresh = '2026-12-12T11:00:00Z';
const stale = '2026-12-07T20:41:02Z'; // >24h before NOW

const assets = [
  { externalId: 'aquaflow-field-hardware', teamRef: 'Field Hardware' },
  { externalId: 'aquaflow-iot-gateway', teamRef: 'IoT Connectivity' },
  { externalId: 'aquaflow-ingestion-api', teamRef: 'Platform Ingestion' },
  { externalId: 'aquaflow-billing-run', teamRef: 'Billing Operations' },
];

const incidents = [
  { key: 'AQF-3', assetId: 'aquaflow-meter-cohort-7', state: 'investigating', lastSeen: fresh },
  { key: 'AQF-11', assetId: 'aquaflow-field-hardware', state: 'investigating', summary: 'field gateway hardware degraded', severity: 'high', lastSeen: fresh },
  { key: 'AQF-17', assetId: 'aquaflow-iot-gateway', state: 'recovered', summary: 'Recovered: gateway unreachable', lastSeen: fresh },
  { key: 'AQF-99', assetId: 'aquaflow-billing-run', state: 'investigating', summary: 'billing rejections', lastSeen: stale },
];

test('downstream services are classified from their own fresh signals only', () => {
  const out = assessServices({ incident: incidents[0], impactedAssets: assets, incidents, now: NOW });
  assert.deepEqual(out.map((a) => [a.externalId, a.status]), [
    ['aquaflow-field-hardware', 'affected'],
    ['aquaflow-iot-gateway', 'working'],
    ['aquaflow-ingestion-api', 'unknown'],
    ['aquaflow-billing-run', 'unknown'],
  ]);
  assert.equal(out[0].signal.incidentKey, 'AQF-11');
  assert.match(out[0].basis, /own open incident AQF-11/);
  assert.equal(out[1].signal.incidentKey, 'AQF-17');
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
