import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deriveDemoScope } from '../src/lib/demoScope.mjs';

test('no demo observations means no demo scope', () => {
  assert.equal(deriveDemoScope([]), null);
  assert.equal(deriveDemoScope([{ id: 'a', data: { observedStatus: 500 } }]), null);
});

test('latest SmartAd screen observation defines scope incl. ad schedule', () => {
  const scope = deriveDemoScope([
    {
      id: 'older',
      observedAt: '2026-12-12T10:00:00Z',
      data: { demo: true, scenario: 'smartad-screens-down', scenarioLabel: 'Screen dark — Kimathi Street, CBD', expectedPlaysToday: 999 },
    },
    {
      id: 'latest',
      observedAt: '2026-12-12T11:00:00Z',
      data: {
        demo: true,
        scenario: 'smartad-screens-down',
        scenarioLabel: 'Screen dark — Kimathi Street, CBD',
        screenLocation: 'Kimathi Street, CBD',
        expectedPlaysToday: 208,
        playsConfirmedToday: 0,
        billingExposure: 275000,
        currency: 'KES',
        adSchedule: [
          { client: 'Zuri Bank', campaign: 'Savings Week', playsBookedToday: 96, valueKES: 145000, window: '06:00-22:00' },
          { client: 42, campaign: 'Bad Row', playsBookedToday: 'many', valueKES: null },
        ],
        note: 'Synthetic SmartAd demo data.',
      },
    },
  ]);

  assert.equal(scope.scenarioLabel, 'Screen dark — Kimathi Street, CBD');
  assert.equal(scope.screenLocation, 'Kimathi Street, CBD');
  assert.equal(scope.expectedPlaysToday, 208);
  assert.equal(scope.playsConfirmedToday, 0);
  assert.equal(scope.billingExposure, 275000);
  assert.equal(scope.currency, 'KES');
  assert.equal(scope.adSchedule.length, 2);
  assert.deepEqual(scope.adSchedule[0], {
    client: 'Zuri Bank',
    campaign: 'Savings Week',
    playsBookedToday: 96,
    valueKES: 145000,
    window: '06:00-22:00',
  });
  assert.equal(scope.adSchedule[1].client, null);
  assert.equal(scope.adSchedule[1].playsBookedToday, null);
  assert.equal(scope.note, 'Synthetic SmartAd demo data.');
});

test('campaign app scope carries application backlog, not screen plays', () => {
  const scope = deriveDemoScope([
    {
      id: 'app',
      observedAt: '2026-12-12T11:00:00Z',
      data: {
        demo: true,
        scenario: 'smartad-review-backlog',
        scenarioLabel: 'Campaign review backlog',
        pendingApplications: 17,
        oldestApplicationMinutes: 145,
      },
    },
  ]);
  assert.equal(scope.pendingApplications, 17);
  assert.equal(scope.oldestApplicationMinutes, 145);
  assert.equal(scope.expectedPlaysToday, null);
  assert.deepEqual(scope.adSchedule, []);
});
