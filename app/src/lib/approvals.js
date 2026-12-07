import { createHash } from 'node:crypto';
import api, { route } from '@forge/api';
import * as repo from './repo';
import { addWatchers } from './assignments';
import { assignIssue } from './jiraIssues';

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
        description: adf(descriptionText),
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

  // Atomically consume the approval.
  await repo.putProposal({ ...proposal, status: 'executing', startedAt: new Date().toISOString() });

  const targetProject = (proposal.payload && proposal.payload.projectKey) || incident.projectKey;
  const summary = (proposal.payload && proposal.payload.summary) || `Remediation for ${incident.assetId || proposal.issueKey}`;
  const label = (proposal.payload && proposal.payload.label) || 'sg-remediation';
  const remediationIssueKey = await createIssue(
    targetProject,
    summary,
    (proposal.payload && proposal.payload.description) || `Approved remediation for ${proposal.issueKey}.`,
    label
  );
  await linkIssues(remediationIssueKey, proposal.issueKey);

  if (proposal.payload && proposal.payload.assigneeAccountId) {
    await assignIssue(remediationIssueKey, proposal.payload.assigneeAccountId).catch(() => {});
  }
  if (proposal.payload && Array.isArray(proposal.payload.watcherAccountIds)) {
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
    result: 'executed',
    remediationIssueKey,
    timestamp: new Date().toISOString(),
  });

  return {
    ok: true,
    remediationIssueKey,
    taskIssueKey: proposal.payload && proposal.payload.taskKey ? remediationIssueKey : undefined,
    proposalId,
  };
}
