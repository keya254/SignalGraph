import { createHash } from 'node:crypto';
import api, { route } from '@forge/api';
import * as repo from './repo';
import { addWatchers } from './assignments';
import { assignIssue, findIssueByLabel } from './jiraIssues';
import { taskLabel } from './routingRules.mjs';
import { loadEvidenceContext } from './evidenceContext';
import { buildTaskDescriptionAdf } from './taskDescription.mjs';

const PROPOSAL_TTL_MS = 15 * 60 * 1000;

// Stable stringify (sorted keys) so the hash is invariant to KVS JSON key ordering.
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function hashPayload(actionType, payload) {
  return createHash('sha256')
    .update(stableStringify({ actionType, payload }), 'utf8')
    .digest('hex');
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function getCreateIssueTypeId(projectKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const json = await readJson(res);
  const types = (json.issueTypes || json.values || []).filter((t) => !t.subtask);
  const preferred = ['Task', 'Story', 'Bug'];
  const chosen = types.find((t) => preferred.includes(t.name)) || types.find((t) => t.name !== 'Epic') || types[0];
  if (!chosen) throw new Error('no_issue_type');
  return chosen.id;
}

function adf(text) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

async function createIssue(projectKey, summary, descriptionText, label) {
  const issueTypeId = await getCreateIssueTypeId(projectKey);
  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueTypeId },
        summary,
        description: descriptionText && typeof descriptionText === 'object' ? descriptionText : adf(descriptionText),
        labels: [label],
      },
    }),
  });
  const json = await readJson(res);
  if (!res.ok) throw new Error(`remediation_create_failed:${res.status}:${JSON.stringify(json).slice(0, 200)}`);
  return json.key;
}

async function linkIssues(remedialKey, incidentKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: { name: 'Relates' },
      inwardIssue: { key: remedialKey },
      outwardIssue: { key: incidentKey },
    }),
  });
  return res.ok;
}

// Create an immutable proposal (hash binds action + payload). Nothing is executed here.
export async function createProposal({ issueKey, actionType = 'create-remediation', payload }) {
  const now = Date.now();
  const proposal = {
    proposalId: `prop-${now}-${Math.random().toString(36).slice(2, 8)}`,
    issueKey,
    actionType,
    payload,
    hash: hashPayload(actionType, payload),
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PROPOSAL_TTL_MS).toISOString(),
  };
  await repo.putProposal(proposal);
  return proposal;
}

// Approve + execute exactly once. Replays return the prior remediation without a new write.
export async function approveProposal(proposalId, { actorAccountId = null } = {}) {
  const proposal = await repo.getProposal(proposalId);
  if (!proposal) return { ok: false, error: 'not_found' };

  // Idempotent replay: already executed -> return the same issue, do NOT create another.
  if (proposal.status === 'executed' || proposal.status === 'executing') {
    return { ok: true, alreadyExecuted: true, remediationIssueKey: proposal.remediationIssueKey || null };
  }
  // Expired proposals stay distinguishable so the UI can offer a fresh
  // proposal instead of dead-ending on not_pending (the task remains
  // pending-approval and can be re-proposed via createTaskProposal).
  if (proposal.status === 'expired') return { ok: false, error: 'expired', status: proposal.status };
  if (proposal.status !== 'pending') return { ok: false, error: 'not_pending', status: proposal.status };

  if (Date.now() > Date.parse(proposal.expiresAt)) {
    await repo.putProposal({ ...proposal, status: 'expired' });
    return { ok: false, error: 'expired' };
  }
  // Re-check the immutable hash (tamper detection).
  const recomputed = hashPayload(proposal.actionType, proposal.payload);
  if (recomputed !== proposal.hash) {
    return { ok: false, error: 'hash_mismatch', expected: proposal.hash, actual: recomputed };
  }
  // Re-check state: the incident must still exist.
  const incident = await repo.getIncident(proposal.issueKey);
  if (!incident) return { ok: false, error: 'incident_missing' };

  // Issues are for current problems: an ad-hoc remediation for an already
  // recovered incident is not created. (Template follow-up tasks are exempt —
  // recovery-only communication tasks legitimately run after recovery.)
  if (!(proposal.payload && proposal.payload.taskKey) && incident.state === 'recovered') {
    return { ok: false, error: 'incident_recovered' };
  }

  // Atomically consume the approval.
  await repo.putProposal({ ...proposal, status: 'executing', startedAt: new Date().toISOString() });

  const targetProject = (proposal.payload && proposal.payload.projectKey) || incident.projectKey;
  const summary = (proposal.payload && proposal.payload.summary) || `Remediation for ${incident.assetId || proposal.issueKey}`;
  // Deterministic labels make execution idempotent across proposals: a task
  // proposal carries its task label; a generic remediation gets one label per
  // incident, so re-proposing after expiry can never create a duplicate.
  const label =
    (proposal.payload && proposal.payload.label) ||
    (proposal.payload && proposal.payload.taskKey
      ? taskLabel(proposal.issueKey, proposal.payload.taskKey)
      : `sg-remediation-${String(proposal.issueKey).toLowerCase()}`);

  // Dedupe before creating: if an earlier proposal (or the auto-create path)
  // already created this work, reuse it instead of creating a duplicate.
  let remediationIssueKey = await findIssueByLabel(targetProject, label).catch(() => null);
  const alreadyExisted = Boolean(remediationIssueKey);
  if (!remediationIssueKey) {
    // Rich description from recorded context (what happened / affected asset /
    // what to look for) so the created issue is actionable on its own.
    const taskRecord =
      proposal.payload && proposal.payload.taskKey
        ? await repo.getTask(proposal.issueKey, proposal.payload.taskKey).catch(() => null)
        : null;
    const assetRecord = incident.assetId ? await repo.getAsset(incident.assetId).catch(() => null) : null;
    const evCtx = await loadEvidenceContext(proposal.issueKey).catch(() => ({}));
    const description = buildTaskDescriptionAdf({
      incident,
      taskSummary: summary,
      instructions:
        proposal.payload && proposal.payload.description && proposal.payload.description !== summary
          ? proposal.payload.description
          : null,
      requiresApproval: Boolean(proposal.payload && (proposal.payload.taskKey || proposal.payload.requiresApproval)),
      proposalId,
      assigneeDisplayName:
        (proposal.payload && proposal.payload.assigneeDisplayName) ||
        (taskRecord && taskRecord.assigneeDisplayName) ||
        incident.assigneeDisplayName ||
        null,
      teamRef: incident.teamRef || (taskRecord && taskRecord.role) || null,
      assetLocation: assetRecord && assetRecord.location,
      environment: incident.environment || (assetRecord && assetRecord.environment) || null,
      evidence: evCtx,
    });
    remediationIssueKey = await createIssue(targetProject, summary, description, label);
  }
  await linkIssues(remediationIssueKey, proposal.issueKey);

  const defaultAssignee =
    (proposal.payload && proposal.payload.assigneeAccountId) || incident.assigneeAccountId || null;
  if (!alreadyExisted && defaultAssignee) {
    await assignIssue(remediationIssueKey, defaultAssignee).catch(() => {});
  }
  if (!alreadyExisted && proposal.payload && Array.isArray(proposal.payload.watcherAccountIds)) {
    await addWatchers(remediationIssueKey, proposal.payload.watcherAccountIds);
  }

  if (proposal.payload && proposal.payload.taskKey) {
    try {
      const task = await repo.getTask(proposal.issueKey, proposal.payload.taskKey);
      if (task) {
        await repo.putTask({
          ...task,
          status: 'created',
          issueKey: remediationIssueKey,
          assigneeAccountId: proposal.payload.assigneeAccountId || task.assigneeAccountId || null,
          assigneeDisplayName: proposal.payload.assigneeDisplayName || task.assigneeDisplayName || null,
          assigneeGroup: proposal.payload.assigneeGroup || task.assigneeGroup || null,
          skills: proposal.payload.skills || task.skills || [],
          assignmentRationale: proposal.payload.assignmentRationale || task.assignmentRationale || null,
          proposalId,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (e) {
      console.error('[approvals] task_update_failed', String(e));
    }
  }

  const executed = {
    ...proposal,
    status: 'executed',
    remediationIssueKey,
    executedAt: new Date().toISOString(),
  };
  await repo.putProposal(executed);
  await repo.addAudit({
    operationId: `audit-${proposalId}`,
    actor: actorAccountId,
    action: proposal.payload && proposal.payload.taskKey ? 'approve-task' : 'approve-proposal',
    proposalId,
    incidentKey: proposal.issueKey,
    result: alreadyExisted ? 'executed-existing' : 'executed',
    remediationIssueKey,
    timestamp: new Date().toISOString(),
  });

  return {
    ok: true,
    alreadyExisted,
    remediationIssueKey,
    taskIssueKey: proposal.payload && proposal.payload.taskKey ? remediationIssueKey : undefined,
    proposalId,
  };
}

// (Re-)propose an approval-gated follow-up task. Used when the original
// proposal expired (15-minute TTL) while the task stayed pending-approval.
// Never duplicates work: an already-created/linked issue (deterministic
// label) is reused and the task marked created; a still-pending fresh
// proposal is returned as-is; only otherwise is a new proposal minted and
// pointed to by the task.
export async function createTaskProposal(issueKey, taskKey) {
  const incident = await repo.getIncident(issueKey);
  if (!incident) return { ok: false, error: 'incident_missing' };
  const task = await repo.getTask(issueKey, taskKey);
  if (!task) return { ok: false, error: 'task_not_found' };
  if (task.status === 'created' && task.issueKey) {
    return { ok: true, alreadyCreated: true, issueKey: task.issueKey, task };
  }

  const label = task.label || taskLabel(issueKey, taskKey);
  const projectKey = task.projectKey || incident.projectKey;
  const existingIssue = await findIssueByLabel(projectKey, label).catch(() => null);
  if (existingIssue) {
    const marked = {
      ...task,
      status: 'created',
      issueKey: existingIssue,
      updatedAt: new Date().toISOString(),
      rationale: 'existing linked task reused by deterministic label (re-propose check)',
    };
    await repo.putTask(marked);
    return { ok: true, alreadyExisted: true, issueKey: existingIssue, task: marked };
  }

  if (task.proposalId) {
    const current = await repo.getProposal(task.proposalId).catch(() => null);
    if (current && current.status === 'pending' && Date.now() < Date.parse(current.expiresAt)) {
      return { ok: true, reused: true, proposal: current, task };
    }
    if (current && current.status === 'executed' && current.remediationIssueKey) {
      const marked = { ...task, status: 'created', issueKey: current.remediationIssueKey, updatedAt: new Date().toISOString() };
      await repo.putTask(marked);
      return { ok: true, alreadyExecuted: true, issueKey: current.remediationIssueKey, task: marked };
    }
  }

  const proposal = await createProposal({
    issueKey,
    actionType: 'create-task',
    payload: {
      taskKey,
      label,
      projectKey,
      summary: task.summary,
      description: task.summary,
      role: task.role || null,
      requiresApproval: true,
      assigneeAccountId: task.assigneeAccountId || null,
      assigneeDisplayName: task.assigneeDisplayName || null,
      assigneeGroup: task.assigneeGroup || null,
      watcherAccountIds: (task.watchers || []).map((w) => (typeof w === 'string' ? w : w && w.accountId)).filter(Boolean),
      skills: task.skills || [],
      assignmentRationale: task.assignmentRationale || null,
    },
  });
  const marked = {
    ...task,
    status: 'pending-approval',
    proposalId: proposal.proposalId,
    updatedAt: new Date().toISOString(),
  };
  await repo.putTask(marked);
  await repo
    .addAudit({
      operationId: `task-repropose-${issueKey}-${taskKey}-${Date.now()}`,
      action: 'task.reproposed',
      incidentKey: issueKey,
      templateKey: taskKey,
      proposalId: proposal.proposalId,
      at: new Date().toISOString(),
    })
    .catch(() => {});
  return { ok: true, proposal, task: marked };
}
