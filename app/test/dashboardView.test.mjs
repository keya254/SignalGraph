import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  deriveAssetStatus,
  deriveBusinessImpact,
  deriveFleetHealth,
  deriveReportMetrics,
  formatDurationSeconds,
  monitoringPolicy,
  sortByPriority,
} from '../src/lib/dashboardView.mjs';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const iso = (minsAgo) => new Date(NOW - minsAgo * 60000).toISOString();

test('fleet status: active heartbeat incident is offline, active app incident is degraded', () => {
  const incidents = [
    { key: 'SMAD-1', assetId: 'smartad-screen-01', state: 'investigating', severity: 'high', signalType: 'screen_heartbeat', firstSeen: iso(14), lastSeen: iso(14) },
    { key: 'SMAD-9', assetId: 'smartad-campaign-app', state: 'investigating', severity: 'high', signalType: 'application_errors', firstSeen: iso(30), lastSeen: iso(5) },
  ];
  assert.equal(deriveAssetStatus({ externalId: 'smartad-screen-01' }, incidents, NOW).status, 'down');
  assert.equal(deriveAssetStatus({ externalId: 'smartad-screen-01' }, incidents, NOW).label, 'Offline');
  assert.equal(deriveAssetStatus({ externalId: 'smartad-campaign-app' }, incidents, NOW).status, 'degraded');
});

test('fleet status: no signal and stale signals are unknown, never healthy', () => {
  assert.equal(deriveAssetStatus({ externalId: 'smartad-screen-02' }, [], NOW).status, 'unknown');
  const stale = [
    { key: 'SMAD-20', assetId: 'smartad-screen-03', state: 'recovered', severity: 'high', signalType: 'screen_heartbeat', firstSeen: iso(3000), lastSeen: iso(2900) },
  ];
  assert.equal(deriveAssetStatus({ externalId: 'smartad-screen-03' }, stale, NOW).status, 'unknown');
  const freshRecovery = [
    { key: 'SMAD-21', assetId: 'smartad-screen-04', state: 'recovered', severity: 'high', signalType: 'screen_heartbeat', firstSeen: iso(120), lastSeen: iso(10) },
  ];
  const working = deriveAssetStatus({ externalId: 'smartad-screen-04' }, freshRecovery, NOW);
  assert.equal(working.status, 'working');
  assert.match(working.basis, /recovery signal/i);
});

test('fleet health aggregates counts and strips raw owner account ids', () => {
  const fleet = deriveFleetHealth(
    [
      { externalId: 'smartad-screen-01', environment: 'production', teamRef: 'Field Operations', ownerAccountId: 'raw-account-id', demo: true },
      { externalId: 'smartad-screen-02', teamRef: 'Field Operations' },
    ],
    [{ key: 'SMAD-1', assetId: 'smartad-screen-01', state: 'open', severity: 'high', signalType: 'screen_heartbeat', lastSeen: iso(14) }],
    NOW
  );
  assert.deepEqual(fleet.counts, { total: 2, down: 1, degraded: 0, working: 0, unknown: 1, withActiveIncident: 1 });
  assert.equal('ownerAccountId' in fleet.assets[0], false);
  assert.equal(fleet.assets[0].type, 'Hardware');
});

test('business impact sums booked plays across screens (208 + 272 = 480)', () => {
  const impact = deriveBusinessImpact([
    { affected: { adSchedule: [
      { client: 'Zuri Bank', campaign: 'Savings Week', playsBookedToday: 96, valueKES: 145000 },
      { client: 'Nairobi Coffee Co.', campaign: 'First Sip Morning', playsBookedToday: 64, valueKES: 58000 },
      { client: 'Twiga Insurance', campaign: 'Cover the Journey', playsBookedToday: 48, valueKES: 72000 },
    ] } },
    { affected: { adSchedule: [
      { client: 'Savanna Motors', campaign: 'Test Drive Weekend', playsBookedToday: 120, valueKES: 210000 },
      { client: 'Moko Furniture', campaign: 'Home Refresh Sale', playsBookedToday: 80, valueKES: 96000 },
      { client: 'Orbit Telecom', campaign: '5G Everywhere', playsBookedToday: 72, valueKES: 132000 },
    ] } },
  ]);
  assert.equal(impact.hasData, true);
  assert.equal(impact.campaignsAffected, 6);
  assert.equal(impact.scheduledPlays, 480);
  assert.equal(deriveBusinessImpact([{ affected: {} }]).hasData, false);
  assert.equal(deriveBusinessImpact([]).scheduledPlays, null);
});

test('fleet status: a fresh healthy heartbeat marks the asset working; stale heartbeat does not', () => {
  const asset = { externalId: 'smartad-screen-02' };
  const working = deriveAssetStatus(asset, [], NOW, { at: iso(5), source: 'simulator' });
  assert.equal(working.status, 'working');
  assert.match(working.basis, /healthy heartbeat/i);
  const stale = deriveAssetStatus(asset, [], NOW, { at: iso(3000), source: 'simulator' });
  assert.equal(stale.status, 'unknown');
});

test('fleet status: an active incident overrides a heartbeat (asset is not working while down)', () => {
  const incidents = [
    { key: 'SMAD-1', assetId: 'smartad-screen-01', state: 'investigating', severity: 'high', signalType: 'screen_heartbeat', firstSeen: iso(14), lastSeen: iso(14) },
  ];
  const status = deriveAssetStatus({ externalId: 'smartad-screen-01' }, incidents, NOW, { at: iso(1), source: 'simulator' });
  assert.equal(status.status, 'down');
});

test('priority sort puts critical/high first, then most recent', () => {
  const sorted = sortByPriority([
    { key: 'B-2', severity: 'low', lastSeen: iso(1) },
    { key: 'A-1', severity: 'high', lastSeen: iso(50) },
    { key: 'C-3', severity: 'high', lastSeen: iso(5) },
    { key: 'D-4', severity: 'critical', lastSeen: iso(500) },
  ]);
  assert.deepEqual(sorted.map((i) => i.key), ['D-4', 'C-3', 'A-1', 'B-2']);
});

test('report metrics derive MTTR from recorded durations and keep unmeasured metrics null', () => {
  const reports = deriveReportMetrics([
    { key: 'A-1', assetId: 'smartad-screen-01', state: 'recovered', signalType: 'screen_heartbeat', firstSeen: iso(60), lastSeen: iso(30), occurrenceCount: 4 },
    { key: 'A-2', assetId: 'smartad-campaign-app', state: 'recovered', signalType: 'application_errors', firstSeen: iso(120), lastSeen: iso(30), occurrenceCount: 1 },
    { key: 'A-3', assetId: 'smartad-screen-11', state: 'investigating', severity: 'critical', signalType: 'screen_heartbeat', firstSeen: iso(10), lastSeen: iso(10), occurrenceCount: 2, slaDueAt: iso(5) },
  ], NOW);
  assert.equal(reports.resolvedCount, 2);
  assert.equal(reports.meanTimeToResolveMinutes, 60);
  assert.equal(reports.availabilityPercent, null);
  assert.equal(reports.meanTimeToDetectMinutes, null);
  assert.equal(reports.duplicateObservationsSuppressed, 4);
  assert.equal(reports.slaOverdue, 1);
  assert.deepEqual(reports.byCategory.find((c) => c.category === 'Hardware'), { category: 'Hardware', count: 2 });
  assert.deepEqual(reports.byCategory.find((c) => c.category === 'API'), { category: 'API', count: 1 });
});

test('monitoring policy converts interval and thresholds into nominal windows', () => {
  const policy = monitoringPolicy({ intervalSeconds: 60, missedHeartbeats: 3, healthySignalsRequired: 2 });
  assert.equal(policy.detectionSeconds, 180);
  assert.equal(policy.recoverySeconds, 120);
  assert.equal(formatDurationSeconds(180), '3 min');
  assert.equal(formatDurationSeconds(45), '45 sec');
  assert.equal(monitoringPolicy({}).detectionSeconds, 180);
});
