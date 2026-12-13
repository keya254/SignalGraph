import api, { route } from '@forge/api';
import * as repo from './repo';
import { shouldAutoCloseTaskOnRecovery } from './taskPlan.mjs';

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function getCreateIssueTypeId(projectKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const json = await readJson(res);
  const types = (json.issueTypes || json.values || []).filter((t) => !t.subtask);
  const preferred = ['Task', 'Story', 'Bug'];
  const chosen =
    types.find((t) => preferred.includes(t.name)) || types.find((t) => t.name !== 'Epic') || types[0];
  if (!chosen) throw new Error('no_issue_type');
  return chosen.id;
}

function adf(text) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: String(text || '') }] }],
  };
}

export async function createIssue({ projectKey, issueTypeId, summary, description, labels }) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueTypeId },
        summary,
        description: description && typeof description === 'object' ? description : adf(description),
        labels: (labels && labels.filter(Boolean)) || [],
      },
    }),
  });
  const json = await readJson(res);
  if (!res.ok) {
    throw new Error(`issue_create_failed:${res.status}:${JSON.stringify(json).slice(0, 200)}`);
  }
  return json.key;
}

export async function findIssueByLabel(projectKey, label) {
  const jql = `project = "${projectKey}" AND labels = "${label}"`;
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, fields: ['key'], maxResults: 1 }),
  });
  if (!res.ok) return null;
  const json = await readJson(res);
  return (json.issues && json.issues[0] && json.issues[0].key) || null;
}

export async function linkIssues(taskKey, incidentKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: { name: 'Relates' },
      inwardIssue: { key: taskKey },
      outwardIssue: { key: incidentKey },
    }),
  });
  return res.ok;
}

export async function assignIssue(issueKey, accountId) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/assignee`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
  });
  return res.ok;
}

export async function getIssueStatus(issueKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=status`);
  if (!res.ok) return null;
  const json = await readJson(res);
  const status = json && json.fields && json.fields.status;
  return status ? { name: status.name, category: status.statusCategory && status.statusCategory.key } : null;
}

export async function listTransitions(issueKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
  if (!res.ok) return [];
  const json = await readJson(res);
  return json.transitions || [];
}

export async function transitionIssue(issueKey, transitionId) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transition: { id: transitionId } }),
  });
  return res.ok;
}

export async function addComment(issueKey, text) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: adf(text) }),
  });
  return res.ok;
}

// Keep the Jira issue status in step with monitoring-verified incident state:
// recovered -> Done (cleared), investigating again -> back to In Progress.
// Best-effort: returns what it did, throws only on API read failures caller catches.
export async function syncIssueStatusForIncidentState(issueKey, incidentState) {
  const current = await getIssueStatus(issueKey);
  if (!current) return { action: 'unknown-status' };
  const transitions = await listTransitions(issueKey);
  const byCategory = (cat) => transitions.find((t) => t.to && t.to.statusCategory && t.to.statusCategory.key === cat);
  const byName = (names) => transitions.find((t) => t.to && names.includes(String(t.to.name || '').toLowerCase()));

  if (incidentState === 'recovered' && current.category !== 'done') {
    const target = byName(['done', 'closed', 'resolved']) || byCategory('done');
    if (!target) return { action: 'no-done-transition' };
    const ok = await transitionIssue(issueKey, target.id);
    return { action: ok ? 'cleared' : 'transition-failed', toStatus: target.to && target.to.name };
  }
  if (incidentState !== 'recovered' && current.category === 'done') {
    const target = byName(['in progress', 'in-progress', 'to do']) || byCategory('indeterminate');
    if (!target) return { action: 'no-reopen-transition' };
    const ok = await transitionIssue(issueKey, target.id);
    return { action: ok ? 'reopened' : 'transition-failed', toStatus: target.to && target.to.name };
  }
  return { action: 'in-sync', status: current.name };
}

// When monitoring verifies recovery, auto-close the incident's linked
// TECHNICAL tasks (restore/verify/...): the recovery signal is their
// completion evidence. Communication tasks and recovery-only work (created
// by the recovery itself) are excluded — see shouldAutoCloseTaskOnRecovery.
// Best-effort per task; returns the keys actually transitioned to Done.
export async function closeLinkedTasksOnRecovery(incidentKey, reason) {
  const closed = [];
  const tasks = await repo.listTasks(incidentKey).catch(() => []);
  for (const task of tasks || []) {
    if (!shouldAutoCloseTaskOnRecovery(task)) continue;
    const status = await getIssueStatus(task.issueKey).catch(() => null);
    if (!status || status.category === 'done') continue;
    await addComment(
      task.issueKey,
      `Auto-closed by SignalGraph: ${reason} This technical task is cleared by the verified recovery signal — reopen manually if the problem recurs.`
    ).catch(() => {});
    const sync = await syncIssueStatusForIncidentState(task.issueKey, 'recovered').catch(() => null);
    if (sync && sync.action === 'cleared') closed.push(task.issueKey);
  }
  return closed;
}

// Reopen any linked tasks currently sitting in Done (used when monitoring
// reopens an incident or verification rejects a premature Done).
export async function reopenDoneLinkedTasks(incidentKey, reason) {
  const reopened = [];
  const tasks = await repo.listTasks(incidentKey).catch(() => []);
  for (const task of tasks || []) {
    if (!task || !task.issueKey) continue;
    const status = await getIssueStatus(task.issueKey).catch(() => null);
    if (!status || status.category !== 'done') continue;
    const sync = await syncIssueStatusForIncidentState(task.issueKey, 'investigating').catch(() => null);
    if (sync && sync.action === 'reopened') {
      await addComment(
        task.issueKey,
        `Reopened by SignalGraph verification of ${incidentKey}: ${reason} This task was marked done, but monitoring has not confirmed recovery yet — please re-check it.`
      ).catch(() => {});
      await repo.putTask({
        ...task,
        reopenCount: (Number(task.reopenCount) || 0) + 1,
        lastReopenedAt: new Date().toISOString(),
      }).catch(() => {});
      reopened.push(task.issueKey);
    }
  }
  return reopened;
}
