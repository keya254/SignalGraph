import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deriveServiceHealth, latestObservation, STALE_AFTER_MS } from '../src/lib/nodeHealth.mjs';

const now = Date.parse('2026-12-07T12:00:00Z');
const recent = '2026-12-07T11:59:00Z';
const old = new Date(now - STALE_AFTER_MS - 1000).toISOString();

test('no typed observation is unknown, not down', () => {
  assert.equal(deriveServiceHealth(null, now).health, 'unknown');
  assert.equal(deriveServiceHealth({ observedAt: recent, data: {} }, now).health, 'unknown');
});

test('HTTP observations map to health and keep the real status code', () => {
  const healthy = deriveServiceHealth({ observedAt: recent, data: { observedStatus: 200 } }, now);
  assert.equal(healthy.health, 'healthy');
  assert.equal(healthy.observedStatus, 200);

  assert.equal(deriveServiceHealth({ observedAt: recent, data: { observedStatus: 404 } }, now).health, 'degraded');
  assert.equal(deriveServiceHealth({ observedAt: recent, data: { observedStatus: 500 } }, now).health, 'down');
  assert.equal(deriveServiceHealth({ observedAt: recent, data: { observedStatus: 503 } }, now).health, 'down');
});

test('monitor errors are down and drift/findings are degraded', () => {
  assert.equal(deriveServiceHealth({ observedAt: recent, data: { error: 'timeout' } }, now).health, 'down');
  assert.equal(
    deriveServiceHealth({ observedAt: recent, data: { drifts: [{ pkg: 'x', drift: 'major' }] } }, now).health,
    'degraded'
  );
  assert.equal(deriveServiceHealth({ observedAt: recent, data: { drifts: [] } }, now).health, 'healthy');
  assert.equal(
    deriveServiceHealth({ observedAt: recent, data: { findings: [{ type: 'missing_header' }] } }, now).health,
    'degraded'
  );
  assert.equal(deriveServiceHealth({ observedAt: recent, data: { findings: [] } }, now).health, 'healthy');
});

test('explicit domain health is honored (device/billing demo evidence)', () => {
  assert.equal(
    deriveServiceHealth({ observedAt: recent, data: { health: 'down', scenarioLabel: 'Lost meter cohort' } }, now).health,
    'down'
  );
  assert.equal(
    deriveServiceHealth({ observedAt: recent, data: { health: 'degraded', scenarioLabel: 'Billing rejections' } }, now).health,
    'degraded'
  );
  assert.equal(deriveServiceHealth({ observedAt: recent, data: { health: 'healthy' } }, now).health, 'healthy');
});

test('old telemetry becomes stale rather than down', () => {
  assert.equal(deriveServiceHealth({ observedAt: old, data: { observedStatus: 200 } }, now).health, 'stale');
  assert.equal(deriveServiceHealth({ observedAt: old, data: { observedStatus: 500 } }, now).health, 'stale');
});

test('latestObservation ignores runbook evidence and sorts by observation time', () => {
  const evidence = [
    { id: 'r', kind: 'runbook', summary: 'runbook', fetchedAt: recent },
    { id: 'a', kind: 'http_health', observedAt: '2026-12-07T10:00:00Z', data: { observedStatus: 500 } },
    { id: 'b', kind: 'http_health', observedAt: '2026-12-07T11:00:00Z', data: { observedStatus: 200 } },
  ];
  assert.equal(latestObservation(evidence).id, 'b');
});
