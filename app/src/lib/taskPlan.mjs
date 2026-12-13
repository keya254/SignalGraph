// Pure task-planning/execution harness. Keeps dedupe, skip/fail decisions and
// partial-failure accounting testable without Forge/Jira.

export const MAX_TASK_TEMPLATES = 10;

export function planTaskExecutions({ templates, existingTasks, projectKey }) {
  const byKey = new Map();
  for (const task of existingTasks || []) {
    if (task && task.templateKey) byKey.set(task.templateKey, task);
  }
  const seen = new Set();
  const actions = [];
  for (const template of (templates || []).slice(0, MAX_TASK_TEMPLATES)) {
    if (!template || !template.key) {
      actions.push({ action: 'skip', reason: 'missing_key', template });
      continue;
    }
    if (seen.has(template.key)) {
      actions.push({ action: 'skip', reason: 'duplicate_template', template });
      continue;
    }
    seen.add(template.key);
    const existing = byKey.get(template.key);
    if (existing && (existing.status === 'created' || existing.status === 'pending-approval')) {
      actions.push({ action: 'skip', reason: `already_${existing.status}`, template, existing });
      continue;
    }
    if (!projectKey) {
      actions.push({ action: 'fail', reason: 'no_project_key', template, existing });
      continue;
    }
    actions.push({
      action: template.requiresApproval ? 'approval' : 'create',
      template,
      existing,
      retry: Boolean(existing && existing.status === 'failed'),
    });
  }
  return actions;
}

// Executes actions sequentially; one failure does not stop later tasks. The
// executor returns one of: 'created' | 'approval' | 'existing'.
export async function runTaskPlan({ actions, execute }) {
  const summary = { created: 0, existing: 0, pending: 0, failed: 0, skipped: 0 };
  for (const action of actions || []) {
    if (action.action === 'skip') {
      summary.skipped += 1;
      continue;
    }
    if (action.action === 'fail') {
      summary.failed += 1;
      continue;
    }
    try {
      const outcome = await execute(action);
      if (outcome === 'approval') summary.pending += 1;
      else if (outcome === 'existing') summary.existing += 1;
      else summary.created += 1;
    } catch {
      summary.failed += 1;
    }
  }
  return summary;
}

// Which linked tasks may auto-close when monitoring verifies recovery?
// Technical follow-ups (restore, verify, reconcile-by-recovery-signal) yes —
// the recovery signal IS their completion evidence. Excluded:
// - recovery-only tasks (created ON recovery, e.g. make-good reconciliation
//   and advertiser all-clear notices — that work starts at recovery);
// - customer-communication templates (apology/all-clear notices), whose
//   completion is a human attestation, never a monitoring signal.
export const COMMS_TEMPLATE_KEYS = new Set(['prepare-advertiser-notice', 'advertiser-all-clear']);

export function shouldAutoCloseTaskOnRecovery(task) {
  if (!task || !task.issueKey) return false;
  if (task.recoveryOnly === true) return false;
  if (COMMS_TEMPLATE_KEYS.has(task.templateKey)) return false;
  if (task.requiresApproval && /advertiser|notice|all-clear|all clear|customer/i.test(task.summary || '')) return false;
  return true;
}
