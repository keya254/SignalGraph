import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  RoutingConfigSchema,
  SMARTAD_DEMO_RULES,
  matchesPattern,
  mergeDemoRules,
  normalizeTaskTemplates,
  resolveRouteFromRules,
  ruleMatches,
  taskLabel,
} from '../src/lib/routingRules.mjs';

const event = {
  source: 'simulator',
  assetId: 'smartad-screen-01',
  environment: 'production',
  severity: 'high',
  signalType: 'screen_heartbeat',
};
const asset = { externalId: 'smartad-screen-01', projectKey: 'MOBL', teamRef: 'Field Operations' };

test('routing schema accepts the SmartAd demo rules', () => {
  const config = RoutingConfigSchema.parse({ version: 1, rules: SMARTAD_DEMO_RULES });
  assert.equal(config.rules.length, SMARTAD_DEMO_RULES.length);
  assert.ok(config.rules.every((rule) => rule.tasks.length <= 10));
});

test('glob matching and rule conditions are deterministic', () => {
  assert.equal(matchesPattern('smartad-screen-01', 'smartad-screen-*'), true);
  assert.equal(matchesPattern('payments-api-prod', 'smartad-*'), false);
  const rule = {
    id: 'r',
    enabled: true,
    priority: 1,
    match: { service: 'smartad-*', environment: 'production', severityIn: ['high', 'critical'] },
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
    { id: 'generic', enabled: true, priority: 20, match: { service: 'smartad-*' }, route: { teamRef: 'Platform' }, tasks: [] },
    { id: 'screen', enabled: true, priority: 10, match: { service: 'smartad-screen-*' }, route: { projectKey: 'MOBL', slaMinutes: 60 }, tasks: [] },
  ];
  const resolved = resolveRouteFromRules(rules, event, asset);
  assert.equal(resolved.ruleId, 'screen');
  assert.equal(resolved.projectKey, 'MOBL');
  assert.equal(resolved.teamRef, 'Field Operations');
  assert.equal(resolved.slaMinutes, 60);

  const none = resolveRouteFromRules([], event, asset);
  assert.equal(none.ruleId, null);
  assert.equal(none.projectKey, 'MOBL');
  assert.equal(none.teamRef, 'Field Operations');
});

test('unknown asset/rule does not guess an owner or team', () => {
  const resolved = resolveRouteFromRules([], { ...event, assetId: 'unmapped-demo' }, null);
  assert.equal(resolved.ruleId, null);
  assert.equal(resolved.projectKey, null);
  assert.equal(resolved.ownerAccountId, null);
  assert.equal(resolved.teamRef, null);
  assert.deepEqual(resolved.tasks, []);
});

test('SmartAd screen rules route to Field Ops with recovery-only advertiser all-clear', () => {
  const resolved = resolveRouteFromRules(SMARTAD_DEMO_RULES, event, asset);
  assert.equal(resolved.ruleId, 'smartad-screen-down');
  assert.equal(resolved.teamRef, 'Field Operations');
  assert.equal(resolved.assigneeGroup, 'sad-field-ops');
  assert.ok(resolved.tasks.some((task) => task.key === 'restore-screen' && task.role === 'Field Operations'));
  assert.ok(resolved.tasks.some((task) => task.key === 'prepare-advertiser-notice' && task.requiresApproval && task.role === 'Marketing Communications'));
  // All-clear communications belong to recovery, not to the outage itself.
  assert.ok(!resolved.tasks.some((task) => task.key === 'advertiser-all-clear'));
  assert.ok(resolved.tasksOnRecovery.some((task) => task.key === 'advertiser-all-clear' && task.requiresApproval));
  assert.ok(resolved.tasksOnRecovery.some((task) => task.key === 'reconcile-make-good-plays'));
});

test('campaign app errors and review backlog route by signal type to different teams', () => {
  const appEvent = { ...event, assetId: 'smartad-campaign-app', signalType: 'application_errors' };
  const appAsset = { externalId: 'smartad-campaign-app' };
  const appRoute = resolveRouteFromRules(SMARTAD_DEMO_RULES, appEvent, appAsset);
  assert.equal(appRoute.ruleId, 'smartad-campaign-app-errors');
  assert.equal(appRoute.teamRef, 'Platform Engineering');

  const reviewEvent = { ...event, assetId: 'smartad-campaign-app', signalType: 'review_backlog' };
  const reviewRoute = resolveRouteFromRules(SMARTAD_DEMO_RULES, reviewEvent, appAsset);
  assert.equal(reviewRoute.ruleId, 'smartad-review-backlog');
  assert.equal(reviewRoute.teamRef, 'Campaign Review');
  assert.ok(!reviewRoute.tasks.some((task) => task.key === 'restore-submissions'));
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
  const custom = { id: 'smartad-screen-down', enabled: false, priority: 1, match: {}, route: {}, tasks: [] };
  const merged = mergeDemoRules([custom]);
  const meter = merged.find((rule) => rule.id === 'smartad-screen-down');
  assert.equal(meter.enabled, false);
  assert.ok(merged.some((rule) => rule.id === 'smartad-review-backlog'));
});
