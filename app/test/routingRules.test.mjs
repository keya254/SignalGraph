import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  RoutingConfigSchema,
  WATER_DEMO_RULES,
  matchesPattern,
  mergeDemoRules,
  normalizeTaskTemplates,
  resolveRouteFromRules,
  ruleMatches,
  taskLabel,
} from '../src/lib/routingRules.mjs';

const event = {
  source: 'simulator',
  assetId: 'aquaflow-meter-cohort-7',
  environment: 'production',
  severity: 'high',
};
const asset = { externalId: 'aquaflow-meter-cohort-7', projectKey: 'MOBL', teamRef: 'Meter Operations' };

test('routing schema accepts the water demo rules', () => {
  const config = RoutingConfigSchema.parse({ version: 1, rules: WATER_DEMO_RULES });
  assert.equal(config.rules.length, WATER_DEMO_RULES.length);
  assert.ok(config.rules.every((rule) => rule.tasks.length <= 10));
});

test('glob matching and rule conditions are deterministic', () => {
  assert.equal(matchesPattern('aquaflow-billing-run', 'aquaflow-*'), true);
  assert.equal(matchesPattern('payments-api-prod', 'aquaflow-*'), false);
  const rule = {
    id: 'r',
    enabled: true,
    priority: 1,
    match: { service: 'aquaflow-*', environment: 'production', severityIn: ['high', 'critical'] },
    route: {},
    tasks: [],
  };
  assert.equal(ruleMatches(rule, event, asset), true);
  assert.equal(ruleMatches(rule, { ...event, severity: 'low' }, asset), false);
  assert.equal(ruleMatches(rule, { ...event, environment: 'staging' }, asset), false);
  assert.equal(ruleMatches({ ...rule, enabled: false }, event, asset), false);
});

test('first matching rule by priority wins and falls back to asset fields', () => {
  const rules = [
    { id: 'generic', enabled: true, priority: 20, match: { service: 'aquaflow-*' }, route: { teamRef: 'Platform' }, tasks: [] },
    { id: 'meter', enabled: true, priority: 10, match: { service: 'aquaflow-meter-*' }, route: { projectKey: 'MOBL', slaMinutes: 60 }, tasks: [] },
  ];
  const resolved = resolveRouteFromRules(rules, event, asset);
  assert.equal(resolved.ruleId, 'meter');
  assert.equal(resolved.projectKey, 'MOBL');
  assert.equal(resolved.teamRef, 'Meter Operations');
  assert.equal(resolved.slaMinutes, 60);

  const none = resolveRouteFromRules([], event, asset);
  assert.equal(none.ruleId, null);
  assert.equal(none.projectKey, 'MOBL');
  assert.equal(none.teamRef, 'Meter Operations');
});

test('unknown asset/rule does not guess an owner or team', () => {
  const resolved = resolveRouteFromRules([], { ...event, assetId: 'unmapped-demo' }, null);
  assert.equal(resolved.ruleId, null);
  assert.equal(resolved.projectKey, null);
  assert.equal(resolved.ownerAccountId, null);
  assert.equal(resolved.teamRef, null);
  assert.deepEqual(resolved.tasks, []);
});

test('water demo rules keep meter and payment paths separate', () => {
  const meter = resolveRouteFromRules(WATER_DEMO_RULES, event, asset);
  assert.equal(meter.ruleId, 'aquaflow-meter-path');
  assert.equal(meter.assigneeGroup, 'aqf-iot');
  assert.ok(meter.tasks.some((task) => task.key === 'restore-connectivity' && task.role === 'Meter Operations'));
  assert.ok(meter.tasks.some((task) => task.key === 'tenant-communication' && task.requiresApproval && task.role === 'Customer Care'));

  const paymentEvent = { ...event, assetId: 'aquaflow-payment-processor', severity: 'high' };
  const paymentAsset = { externalId: 'aquaflow-payment-processor' };
  const payment = resolveRouteFromRules(WATER_DEMO_RULES, paymentEvent, paymentAsset);
  assert.equal(payment.ruleId, 'aquaflow-payment-path');
  assert.ok(payment.tasks.some((task) => task.key === 'verify-settlement'));
  assert.ok(!payment.tasks.some((task) => task.key === 'restore-connectivity'));
});

test('task labels are deterministic and Jira-label safe', () => {
  assert.equal(taskLabel('AQF-1', 'restore-connectivity'), 'sg-task-aqf-1-restore-connectivity');
  assert.equal(taskLabel('AQF-1', 'a b/c'), 'sg-task-aqf-1-a-b-c');
  assert.ok(taskLabel('X'.repeat(400), 'Y'.repeat(400)).length <= 200);
});

test('task templates are deduped and capped', () => {
  const tasks = normalizeTaskTemplates([
    { key: 'a', summary: 'A' },
    { key: 'a', summary: 'duplicate' },
    { key: 'b', summary: 'B', requiresApproval: true },
  ]);
  assert.deepEqual(tasks.map((task) => task.key), ['a', 'b']);
  assert.equal(tasks[1].requiresApproval, true);
});

test('mergeDemoRules preserves an existing rule with the same id', () => {
  const custom = { id: 'aquaflow-meter-path', enabled: false, priority: 1, match: {}, route: {}, tasks: [] };
  const merged = mergeDemoRules([custom]);
  const meter = merged.find((rule) => rule.id === 'aquaflow-meter-path');
  assert.equal(meter.enabled, false);
  assert.ok(merged.some((rule) => rule.id === 'aquaflow-payment-path'));
});
