import { test } from 'node:test';
import assert from 'node:assert/strict';

import { applyEventToCorrelation } from '../src/lib/correlation.mjs';

const at = (min) => new Date(Date.parse('2026-12-12T12:00:00Z') + min * 60000).toISOString();
const open = (min) => ({ status: 'open', observedAt: at(min), assetId: 'smartad-screen-01', environment: 'production', signalType: 'screen_heartbeat', severity: 'high' });
const recovered = (min) => ({ ...open(min), status: 'recovered' });

test('open events correlate and count occurrences within one episode', () => {
  const first = applyEventToCorrelation(null, open(0), 'fp1');
  assert.equal(first.state, 'open');
  assert.equal(first.heartbeatOnly, false);
  assert.equal(first.incidentKey, null);
  const second = applyEventToCorrelation(first, open(5), 'fp1');
  assert.equal(second.occurrenceCount, 2);
  assert.equal(second.episode, 0);
});

test('recovery closes the episode; a stale open does not reopen it', () => {
  let c = applyEventToCorrelation(null, open(0), 'fp1');
  c.incidentKey = 'SMAD-1';
  c = applyEventToCorrelation(c, recovered(10), 'fp1');
  assert.equal(c.state, 'recovered');
  const stale = applyEventToCorrelation(c, open(3), 'fp1');
  assert.equal(stale.state, 'recovered');
  assert.equal(stale.incidentKey, 'SMAD-1');
});

test('a newer failure after recovery starts a NEW episode (old incident stays closed)', () => {
  let c = applyEventToCorrelation(null, open(0), 'fp1');
  c.incidentKey = 'SMAD-1';
  c = applyEventToCorrelation(c, recovered(10), 'fp1');
  const next = applyEventToCorrelation(c, open(120), 'fp1');
  assert.equal(next.state, 'open');
  assert.equal(next.incidentKey, null);
  assert.equal(next.episode, 1);
  assert.equal(next.previousIncidentKey, 'SMAD-1');
  assert.equal(next.occurrenceCount, 1);
  assert.equal(next.firstSeen, at(120));
});

test('recovery-first is a heartbeat, not an incident; a later failure starts episode 1 as a real incident', () => {
  const hb = applyEventToCorrelation(null, recovered(0), 'fp1');
  assert.equal(hb.state, 'recovered');
  assert.equal(hb.heartbeatOnly, true);
  const next = applyEventToCorrelation(hb, open(30), 'fp1');
  assert.equal(next.heartbeatOnly, false);
  assert.equal(next.episode, 1);
  assert.equal(next.state, 'open');
});
