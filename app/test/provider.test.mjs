import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { mapStatus, normalizeProviderPayload, stableAlertFingerprint } from '../src/lib/providerEvents.mjs';
import { safeEqualString, verifyAlertmanagerAuth, verifyGrafanaSignature } from '../src/lib/providerAuth.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const readFixture = (name) => readFileSync(join(here, 'fixtures', name), 'utf8');
const amPayload = JSON.parse(readFixture('alertmanager.json'));
const grafanaBody = readFixture('grafana.json');
const grafanaPayload = JSON.parse(grafanaBody);

const ctx = { sourceId: 'alertmanager-prod', environment: 'staging', now: Date.parse('2026-12-07T12:00:00Z') };

test('alertmanager grouped payload becomes one event per alert', () => {
  const { events, alerts, skipped } = normalizeProviderPayload('alertmanager', amPayload, ctx);
  assert.equal(alerts, 2);
  assert.equal(skipped, 0);
  assert.equal(events.length, 2);

  const [firing, resolved] = events;
  assert.equal(firing.status, 'open');
  assert.equal(firing.source, 'alertmanager-prod');
  assert.equal(firing.signalType, 'alert');
  assert.equal(firing.assetId, 'payments-api-prod');
  assert.equal(firing.environment, 'production');
  assert.equal(firing.severity, 'critical');
  assert.equal(firing.summary, 'Payment API 5xx rate above threshold');
  assert.equal(firing.observedAt, '2026-12-07T10:00:00Z');
  assert.equal(firing.deduplicationKey, 'alertmanager:aa11bb22cc33dd44');
  assert.equal(firing.evidence.labels.runbook_url, undefined);
  assert.equal(firing.evidence.annotations.runbook_url, 'https://runbooks.example.com/payments/5xx');

  assert.equal(resolved.status, 'recovered');
  assert.equal(resolved.assetId, 'checkout-api-prod');
  assert.equal(resolved.environment, 'production');
  assert.equal(resolved.observedAt, '2026-12-07T09:30:00Z');
  assert.equal(resolved.deduplicationKey, 'alertmanager:ee55ff66aa77bb88');
});

test('repeated delivery is stable, firing and resolved share a dedup key but differ by event id', () => {
  const first = normalizeProviderPayload('alertmanager', amPayload, ctx).events;
  const second = normalizeProviderPayload('alertmanager', amPayload, ctx).events;
  assert.deepEqual(
    first.map((e) => e.eventId),
    second.map((e) => e.eventId)
  );

  const firing = { ...amPayload, alerts: [{ ...amPayload.alerts[0], status: 'firing' }] };
  const resolved = { ...amPayload, alerts: [{ ...amPayload.alerts[0], status: 'resolved' }] };
  const firingEvent = normalizeProviderPayload('alertmanager', firing, ctx).events[0];
  const resolvedEvent = normalizeProviderPayload('alertmanager', resolved, ctx).events[0];
  assert.equal(firingEvent.deduplicationKey, resolvedEvent.deduplicationKey);
  assert.notEqual(firingEvent.eventId, resolvedEvent.eventId);
  assert.equal(firingEvent.status, 'open');
  assert.equal(resolvedEvent.status, 'recovered');
});

test('grafana grouped payload normalizes and keeps bounded values', () => {
  const { events } = normalizeProviderPayload('grafana', grafanaPayload, {
    sourceId: 'grafana-prod',
    now: ctx.now,
  });
  assert.equal(events.length, 2);
  assert.equal(events[0].source, 'grafana-prod');
  assert.equal(events[0].status, 'open');
  assert.equal(events[0].assetId, 'reports-service-prod');
  assert.equal(events[0].severity, 'warning');
  assert.equal(events[0].deduplicationKey, 'grafana:c6eadffa33fcdf37');
  assert.equal(events[0].evidence.values.B, 44.23943737541908);
  assert.equal(events[1].status, 'recovered');
  assert.equal(events[1].observedAt, '2026-12-07T09:30:00Z');
});

test('missing alert array and unknown provider are rejected', () => {
  assert.throws(() => normalizeProviderPayload('alertmanager', { status: 'firing' }, ctx), /missing_alerts/);
  assert.throws(() => normalizeProviderPayload('unknown', amPayload, ctx), /unknown_provider/);
  assert.throws(() => normalizeProviderPayload('alertmanager', amPayload, { now: Date.now() }), /missing_source/);
});

test('label-only alerts derive a stable fingerprint', () => {
  const a = stableAlertFingerprint({ labels: { b: '2', a: '1' } });
  const b = stableAlertFingerprint({ labels: { a: '1', b: '2' } });
  assert.equal(a, b);
  assert.equal(mapStatus('resolved'), 'recovered');
  assert.equal(mapStatus('firing'), 'open');
  assert.equal(mapStatus('ok'), 'recovered');
});

test('alertmanager bearer and basic auth verify against the source secret', () => {
  const source = { secret: 's3cret-value' };
  assert.equal(verifyAlertmanagerAuth({ Authorization: 'Bearer s3cret-value' }, source).ok, true);
  const basic = `Basic ${Buffer.from('ops:s3cret-value').toString('base64')}`;
  assert.equal(verifyAlertmanagerAuth({ authorization: basic }, source).ok, true);
  assert.equal(verifyAlertmanagerAuth({ Authorization: 'Bearer wrong' }, source).ok, false);
  assert.equal(verifyAlertmanagerAuth({}, source).error, 'missing_authorization');
});

test('grafana HMAC over the raw body verifies', () => {
  const secret = 'grafana-shared-secret';
  const signature = createHmac('sha256', secret).update(grafanaBody, 'utf8').digest('hex');
  const source = { secret };
  assert.equal(
    verifyGrafanaSignature({ headers: { 'X-Grafana-Alerting-Signature': signature }, body: grafanaBody, source }).ok,
    true
  );
  assert.equal(
    verifyGrafanaSignature({ headers: { 'x-grafana-alerting-signature': signature }, body: `${grafanaBody} ` , source }).ok,
    false
  );
  assert.equal(verifyGrafanaSignature({ headers: {}, body: grafanaBody, source }).error, 'missing_signature');
});

test('grafana timestamp header is included and replay is bounded', () => {
  const secret = 'grafana-shared-secret';
  const timestamp = '1700000000';
  const now = 1700000000000;
  const signature = createHmac('sha256', secret).update(`${timestamp}:${grafanaBody}`, 'utf8').digest('hex');
  const source = { secret, timestampHeader: 'X-Grafana-Timestamp' };
  const headers = { 'X-Grafana-Timestamp': timestamp, 'X-Grafana-Alerting-Signature': signature };

  assert.equal(verifyGrafanaSignature({ headers, body: grafanaBody, source, now }).ok, true);
  assert.equal(
    verifyGrafanaSignature({ headers, body: grafanaBody, source, now: now + 10 * 60 * 1000 }).error,
    'stale_timestamp'
  );
  assert.equal(verifyGrafanaSignature({ headers: { 'X-Grafana-Alerting-Signature': signature }, body: grafanaBody, source, now }).error, 'missing_timestamp');
});

test('constant-time string comparison rejects non-strings and length mismatches', () => {
  assert.equal(safeEqualString('abc', 'abc'), true);
  assert.equal(safeEqualString('abc', 'abcd'), false);
  assert.equal(safeEqualString(null, 'abc'), false);
});
