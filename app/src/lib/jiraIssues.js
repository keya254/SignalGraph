import api, { route } from '@forge/api';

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
        description: adf(description),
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
