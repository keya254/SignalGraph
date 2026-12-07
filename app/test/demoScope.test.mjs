import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deriveDemoScope } from '../src/lib/demoScope.mjs';

test('no demo observations means no demo scope', () => {
  assert.equal(deriveDemoScope([]), null);
  assert.equal(deriveDemoScope([{ id: 'a', data: { observedStatus: 500 } }]), null);
});

test('latest demo observation defines the displayed scope', () => {
  const scope = deriveDemoScope([
    {
      id: 'older',
      observedAt: '2026-12-07T10:00:00Z',
      data: { demo: true, scenario: 'water-meter-outage', scenarioLabel: 'Lost meter cohort', affectedMeters: 999 },
    },
    {
      id: 'latest',
      observedAt: '2026-12-07T11:00:00Z',
      data: {
        demo: true,
        scenario: 'water-billing-rejections',
        scenarioLabel: 'Billing run rejections',
        affectedMeters: 1240,
        affectedBuildings: 38,
        affectedAccounts: 1180,
        billingExposure: 42300,
        currency: 'USD',
        rejectedAccounts: 1180,
        note: 'Synthetic demo data.',
      },
    },
  ]);

  assert.equal(scope.scenario, 'water-billing-rejections');
  assert.equal(scope.affectedMeters, 1240);
  assert.equal(scope.affectedBuildings, 38);
  assert.equal(scope.billingExposure, 42300);
  assert.equal(scope.currency, 'USD');
  assert.equal(scope.rejectedAccounts, 1180);
  assert.equal(scope.note, 'Synthetic demo data.');
});

test('payment scope is separate from meter scope', () => {
  const scope = deriveDemoScope([
    {
      id: 'payment',
      observedAt: '2026-12-07T11:30:00Z',
      data: {
        demo: true,
        scenario: 'water-payment-failures',
        declinedPayments: 42,
        settlementDelayMinutes: 120,
        note: 'Separate payment path.',
      },
    },
  ]);
  assert.equal(scope.declinedPayments, 42);
  assert.equal(scope.settlementDelayMinutes, 120);
  assert.equal(scope.affectedMeters, null);
  assert.match(scope.note, /Separate payment path/);
});
