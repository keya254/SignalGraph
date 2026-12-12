import { test } from 'node:test';
import assert from 'node:assert/strict';

import { recoveryCounterPatch } from '../src/lib/smartAdData.mjs';

test('recovery patch zeroes failure counters but leaves labels/notes intact', () => {
  const evidence = {
    demo: true,
    scenarioLabel: 'Campaign review backlog',
    health: 'degraded',
    pendingApplications: 17,
    oldestApplicationMinutes: 145,
    applicationsAwaitingInfo: 4,
    note: 'Synthetic.',
  };
  assert.deepEqual(recoveryCounterPatch(evidence), {
    pendingApplications: 0,
    oldestApplicationMinutes: 0,
    applicationsAwaitingInfo: 0,
  });
  const recovered = { ...evidence, ...recoveryCounterPatch(evidence), scenario: 'smartad-review-backlog-recovery', health: 'healthy' };
  assert.equal(recovered.pendingApplications, 0);
  assert.equal(recovered.note, 'Synthetic.');
  assert.deepEqual(recoveryCounterPatch({}), {});
  assert.deepEqual(recoveryCounterPatch({ screensWithoutNewPlaylist: 20 }), { screensWithoutNewPlaylist: 0 });
});
