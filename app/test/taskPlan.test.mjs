import { test } from 'node:test';
import assert from 'node:assert/strict';

import { planTaskExecutions, runTaskPlan, shouldAutoCloseTaskOnRecovery } from '../src/lib/taskPlan.mjs';

const templates = [
  { key: 'a', summary: 'A' },
  { key: 'b', summary: 'B', requiresApproval: true },
  { key: 'a', summary: 'duplicate' },
];

test('planner dedupes templates and caps the plan', () => {
  const actions = planTaskExecutions({ templates, existingTasks: [], projectKey: 'AQF' });
  assert.deepEqual(
    actions.map((action) => `${action.action}:${action.template.key}`),
    ['create:a', 'approval:b', 'skip:a']
  );
  const many = Array.from({ length: 20 }, (_, i) => ({ key: `t${i}`, summary: `T${i}` }));
  assert.equal(planTaskExecutions({ templates: many, existingTasks: [], projectKey: 'AQF' }).length, 10);
});

test('planner skips created/pending tasks, retries failed and blocks missing project', () => {
  const existing = [
    { templateKey: 'a', status: 'created' },
    { templateKey: 'b', status: 'pending-approval' },
    { templateKey: 'c', status: 'failed' },
  ];
  const actions = planTaskExecutions({
    templates: [
      { key: 'a', summary: 'A' },
      { key: 'b', summary: 'B' },
      { key: 'c', summary: 'C' },
      { key: 'd', summary: 'D' },
    ],
    existingTasks: existing,
    projectKey: 'AQF',
  });
  assert.equal(actions[0].action, 'skip');
  assert.equal(actions[1].action, 'skip');
  assert.equal(actions[2].action, 'create');
  assert.equal(actions[2].retry, true);
  assert.equal(actions[3].action, 'create');

  const noProject = planTaskExecutions({ templates, existingTasks: [], projectKey: null });
  assert.equal(noProject[0].action, 'fail');
  assert.equal(noProject[0].reason, 'no_project_key');
});

test('executor continues after a partial failure and accounts for outcomes', async () => {
  const actions = planTaskExecutions({
    templates: [
      { key: 'ok1', summary: 'OK1' },
      { key: 'boom', summary: 'BOOM' },
      { key: 'ok2', summary: 'OK2', requiresApproval: true },
    ],
    existingTasks: [],
    projectKey: 'AQF',
  });
  const summary = await runTaskPlan({
    actions,
    execute: async (action) => {
      if (action.template.key === 'boom') throw new Error('simulated Jira failure');
      return action.action === 'approval' ? 'approval' : 'created';
    },
  });
  assert.deepEqual(summary, { created: 1, existing: 0, pending: 1, failed: 1, skipped: 0 });
});

test('replanning the same completed work is idempotent', () => {
  const existing = [
    { templateKey: 'a', status: 'created', issueKey: 'AQF-1' },
    { templateKey: 'b', status: 'pending-approval', proposalId: 'p1' },
  ];
  const first = planTaskExecutions({ templates, existingTasks: [], projectKey: 'AQF' });
  const second = planTaskExecutions({ templates, existingTasks: existing, projectKey: 'AQF' });
  assert.equal(first.filter((x) => x.action !== 'skip').length, 2);
  assert.equal(second.filter((x) => x.action !== 'skip').length, 0);
});

test('auto-close on recovery: technical tasks yes, comms and recovery-only work no', () => {
  assert.equal(shouldAutoCloseTaskOnRecovery({ templateKey: 'restore-screen', issueKey: 'SMAD-2' }), true);
  assert.equal(shouldAutoCloseTaskOnRecovery({ templateKey: 'verify-proof-of-play', issueKey: 'SMAD-3' }), true);
  assert.equal(shouldAutoCloseTaskOnRecovery({ templateKey: 'prepare-advertiser-notice', issueKey: 'SMAD-9', requiresApproval: true, summary: 'Prepare apology and make-good notice for affected advertisers' }), false);
  assert.equal(shouldAutoCloseTaskOnRecovery({ templateKey: 'advertiser-all-clear', issueKey: 'SMAD-10', recoveryOnly: true }), false);
  assert.equal(shouldAutoCloseTaskOnRecovery({ templateKey: 'reconcile-make-good-plays', issueKey: 'SMAD-27', recoveryOnly: true }), false);
  assert.equal(shouldAutoCloseTaskOnRecovery({ templateKey: 'restore-screen' }), false); // no issue created yet
  assert.equal(shouldAutoCloseTaskOnRecovery(null), false);
});
