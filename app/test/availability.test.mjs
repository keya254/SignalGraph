import { test } from 'node:test';
import assert from 'node:assert/strict';

import { availabilityRationale, filterByAvailability } from '../src/lib/availability.mjs';

const members = [
  { accountId: 'a1', displayName: 'One' },
  { accountId: 'a2', displayName: 'Two' },
  { accountId: 'a3', displayName: 'Three' },
];

test('availability provider filters group members', () => {
  assert.deepEqual(
    filterByAvailability(members, { availableAccountIds: ['a2'] }).map((m) => m.accountId),
    ['a2']
  );
  assert.deepEqual(
    filterByAvailability(members, { available: ['a1', 'a3'] }).map((m) => m.accountId),
    ['a1', 'a3']
  );
});

test('empty or invalid availability responses fall back to round-robin', () => {
  assert.equal(filterByAvailability(members, {}), null);
  assert.equal(filterByAvailability(members, { availableAccountIds: [] }), null);
  assert.equal(filterByAvailability(members, { availableAccountIds: ['nope'] }), null);
  assert.equal(filterByAvailability([], { availableAccountIds: ['a1'] }), null);
});

test('rationale states whether availability was used', () => {
  assert.match(availabilityRationale('pagerduty', [members[0]]), /pagerduty/);
  assert.match(availabilityRationale('pagerduty', null), /round-robin/);
});
