import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decideVerification } from '../src/lib/verification.mjs';

test('human Done with a recovery signal is confirmed', () => {
  const d = decideVerification({
    incident: { key: 'SMAD-1', assetId: 'smartad-screen-01', state: 'investigating' },
    correlation: { state: 'recovered' },
  });
  assert.equal(d.action, 'confirm');
  assert.equal(d.reason, 'recovery_signal_received');
});

test('human Done without a recovery signal reopens', () => {
  const d = decideVerification({
    incident: { key: 'SMAD-1', assetId: 'smartad-screen-01', state: 'investigating' },
    correlation: { state: 'open' },
  });
  assert.equal(d.action, 'reopen');
  assert.match(d.detail, /No recovery signal from smartad-screen-01/);
});

test('no correlation at all also reopens (never confirm on absence of evidence)', () => {
  const d = decideVerification({ incident: { key: 'SMAD-9', assetId: 'smartad-screen-09' }, correlation: null });
  assert.equal(d.action, 'reopen');
});

test('non-SignalGraph issues are ignored', () => {
  assert.deepEqual(decideVerification({ incident: null, correlation: null }), {
    action: 'ignore',
    reason: 'not_a_signalgraph_incident',
  });
  assert.equal(decideVerification({}).action, 'ignore');
  assert.equal(decideVerification().action, 'ignore');
});

test('second premature Done gets a stronger confirm-first warning', () => {
  const first = decideVerification({ incident: { key: 'SMAD-1', assetId: 'smartad-screen-01' }, correlation: { state: 'open' } });
  assert.equal(first.reopenNumber, 1);
  assert.doesNotMatch(first.detail, /reopen #2/);
  const second = decideVerification({
    incident: { key: 'SMAD-1', assetId: 'smartad-screen-01', verificationReopens: 1 },
    correlation: { state: 'open' },
  });
  assert.equal(second.reopenNumber, 2);
  assert.match(second.detail, /reopen #2/);
  assert.match(second.detail, /confirm the basics first/);
  assert.match(second.detail, /proof-of-play counting resumed/);
});
