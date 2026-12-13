import * as repo from './repo';
import { createProposal } from './approvals';
import { taskLabel, MAX_TASK_TEMPLATES } from './routingRules.mjs';
import {
  assignIssue,
  createIssue,
  findIssueByLabel,
  getCreateIssueTypeId,
  linkIssues,
} from './jiraIssues';
import { addWatchers, resolveAssignment } from './assignments';
import { teamFor } from './demoConfig.mjs';
import { planTaskExecutions, runTaskPlan } from './taskPlan.mjs';
import { loadEvidenceContext } from './evidenceContext';
import { buildTaskDescriptionAdf } from './taskDescription.mjs';

function baseRecord(incident, template, label) {
  return {
    incidentKey: incident.key,
    templateKey: template.key,
    summary: template.summary,
    role: template.role || null,
    requiresApproval: template.requiresApproval === true,
    label,
    projectKey: template.projectKey || incident.projectKey || null,
    demo: Boolean(incident.demo),
    recoveryOnly: template._recoveryOnly === true,
  };
}

async function auditTask(action, incident, template, extra = {}) {
  try {
    await repo.addAudit({
      operationId: `task-${incident.key}-${template.key}-${Date.now()}`,
      action,
      incidentKey: incident.key,
      templateKey: template.key,
      at: new Date().toISOString(),
      ...extra,
    });
  } catch (e) {
    console.error('[tasks] audit_failed', String(e));
  }
}

// Create/update exactly one linked work item per incident/template key. Auto
// templates are created idempotently by a deterministic Jira label; templates
// requiring approval create an immutable proposal instead and wait for a human.
export async function distributeTasks(incident, route) {
  const baseTemplates = route && Array.isArray(route.tasks) ? route.tasks : [];
  const recoveryTemplates =
    incident && incident.state === 'recovered' && route && Array.isArray(route.tasksOnRecovery) ? route.tasksOnRecovery : [];
  const templates = [
    ...baseTemplates.map((template) => ({ ...template, _recoveryOnly: false })),
    ...recoveryTemplates.map((template) => ({ ...template, _recoveryOnly: true })),
  ].slice(0, MAX_TASK_TEMPLATES);
  const empty = { created: 0, existing: 0, pending: 0, failed: 0, skipped: 0 };
  if (!incident || !incident.key || templates.length === 0) return empty;

  const prior = await repo.listTasks(incident.key).catch(() => []);
  // Evidence context for rich task descriptions (what happened / what to look
  // for), fetched once per incident rather than per template.
  const evidenceCtx = await loadEvidenceContext(incident.key).catch(() => ({}));
  const assetRecord = incident.assetId ? await repo.getAsset(incident.assetId).catch(() => null) : null;
  const projectKey = route.projectKey || incident.projectKey || null;
  let defaultIssueTypeId = route.issueTypeId || null;
  const actions = planTaskExecutions({ templates, existingTasks: prior, projectKey });

  let failedBeforeRun = 0;
  for (const action of actions.filter((item) => item.action === 'fail')) {
    const template = action.template;
    const existing = action.existing;
    const iso = new Date().toISOString();
    await repo.putTask({
      ...baseRecord(incident, template, taskLabel(incident.key, template.key)),
      status: 'failed',
      error: action.reason,
      createdAt: (existing && existing.createdAt) || iso,
      updatedAt: iso,
      rationale: 'task template requires a project',
    });
    await auditTask('task.failed', incident, template, { error: action.reason });
    failedBeforeRun += 1;
  }

  const summary = await runTaskPlan({
    actions: actions.filter((item) => item.action !== 'fail'),
    execute: async (action) => {
      const template = action.template;
      const existing = action.existing;
      const label = taskLabel(incident.key, template.key);
      const nowIso = new Date().toISOString();
      const team = teamFor(template.role || route.teamRef);
      const assignment = await resolveAssignment({
        ownerAccountId: template.ownerAccountId || route.ownerAccountId,
        ownerEmail: template.ownerEmail,
        assigneeGroup: template.assigneeGroup || (team && team.group) || route.assigneeGroup,
        watcherGroups: template.watcherGroups || route.watcherGroups,
        watcherEmails: template.watcherEmails,
        skills:
          template.skills && template.skills.length
            ? template.skills
            : (team && team.skills) || route.skills,
      });
      const assignmentFields = {
        assigneeAccountId: (assignment.assignee && assignment.assignee.accountId) || null,
        assigneeDisplayName: (assignment.assignee && assignment.assignee.displayName) || null,
        assigneeGroup: template.assigneeGroup || (team && team.group) || route.assigneeGroup || null,
        skills: assignment.skills,
        watchers: assignment.watchers,
        assignmentRationale: assignment.rationale,
      };

      try {
        // A prior create may have succeeded without the response/KVS write reaching
        // us; reuse the linked issue instead of creating a duplicate.
        const found = await findIssueByLabel(projectKey, label);
        if (found) {
          await linkIssues(found, incident.key).catch(() => {});
          if (assignment.assignee) await assignIssue(found, assignment.assignee.accountId).catch(() => {});
          await addWatchers(found, assignment.watchers.map((watcher) => watcher.accountId));
          await repo.putTask({
            ...baseRecord(incident, template, label),
            ...assignmentFields,
            status: 'created',
            issueKey: found,
            createdAt: (existing && existing.createdAt) || nowIso,
            updatedAt: nowIso,
            rationale: 'existing linked task reused by deterministic label',
          });
          await auditTask('task.existing', incident, template, { issueKey: found });
          return 'existing';
        }

        if (template.requiresApproval === true) {
          const proposal = await createProposal({
            issueKey: incident.key,
            actionType: 'create-task',
            payload: {
              taskKey: template.key,
              label,
              projectKey,
              issueTypeId: template.issueTypeId || route.issueTypeId || null,
              summary: template.summary,
              description: template.description || template.summary,
              role: template.role || null,
              requiresApproval: true,
              assigneeAccountId: assignmentFields.assigneeAccountId,
              assigneeDisplayName: assignmentFields.assigneeDisplayName,
              assigneeGroup: assignmentFields.assigneeGroup,
              watcherAccountIds: assignment.watchers.map((watcher) => watcher.accountId),
              skills: assignment.skills,
              assignmentRationale: assignment.rationale,
            },
          });
          await repo.putTask({
            ...baseRecord(incident, template, label),
            ...assignmentFields,
            status: 'pending-approval',
            proposalId: proposal.proposalId,
            createdAt: (existing && existing.createdAt) || nowIso,
            updatedAt: nowIso,
            rationale: 'approval-gated template; human approval required before creation',
          });
          await auditTask('task.pending_approval', incident, template, { proposalId: proposal.proposalId });
          return 'approval';
        }

        if (!defaultIssueTypeId) defaultIssueTypeId = await getCreateIssueTypeId(projectKey);
        const issueKey = await createIssue({
          projectKey,
          issueTypeId: template.issueTypeId || defaultIssueTypeId,
          summary: template.summary,
          description: buildTaskDescriptionAdf({
            incident,
            taskSummary: template.summary,
            instructions: template.description || null,
            requiresApproval: false,
            assigneeDisplayName: assignmentFields.assigneeDisplayName,
            teamRef: template.role || route.teamRef || incident.teamRef || null,
            assetLocation: assetRecord && assetRecord.location,
            environment: incident.environment || (assetRecord && assetRecord.environment) || null,
            evidence: evidenceCtx,
          }),
          labels: [label, 'sg-task'],
        });
        await linkIssues(issueKey, incident.key).catch(() => {});
        if (assignment.assignee) await assignIssue(issueKey, assignment.assignee.accountId).catch(() => {});
        await addWatchers(issueKey, assignment.watchers.map((watcher) => watcher.accountId));
        await repo.putTask({
          ...baseRecord(incident, template, label),
          ...assignmentFields,
          status: 'created',
          issueKey,
          createdAt: (existing && existing.createdAt) || nowIso,
          updatedAt: nowIso,
          rationale: `configured task template from rule ${route.ruleId || 'mapping'}`,
        });
        await auditTask('task.created', incident, template, { issueKey });
        return 'created';
      } catch (e) {
        const error = String((e && e.message) || e).slice(0, 300);
        await repo.putTask({
          ...baseRecord(incident, template, label),
          status: 'failed',
          error,
          createdAt: (existing && existing.createdAt) || nowIso,
          updatedAt: new Date().toISOString(),
          rationale: 'task creation failed; next incident update retries',
        });
        await auditTask('task.failed', incident, template, { error });
        throw e;
      }
    },
  });

  summary.failed += failedBeforeRun;
  return summary;
}
