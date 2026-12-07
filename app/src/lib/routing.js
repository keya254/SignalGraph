import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import * as repo from './repo';

// Short, Jira-safe label derived from a fingerprint (used as a reconciliation marker
// so a lost create response cannot produce a duplicate incident).
function labelForFingerprint(fingerprint) {
  return `sg-${fingerprint.slice(0, 12)}`;
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// Choose where to file the incident: an explicitly mapped asset project wins,
// otherwise a configured triage project, otherwise the first software project.
async function resolveProjectKey(asset) {
  if (asset && asset.projectKey) return { projectKey: asset.projectKey, triage: false };

  const config = (await kvs.get('config:routing')) || {};
  if (config.triageProjectKey) return { projectKey: config.triageProjectKey, triage: true };

  const res = await api.asApp().requestJira(route`/rest/api/3/project/search`);
  const projects = ((await readJson(res)).values || []).filter((p) => p.projectTypeKey === 'software');
  const chosen = projects[0] || (await readJson(res)).values?.[0];
  if (!chosen) throw new Error('no_project_available');
  await kvs.set('config:routing', { triageProjectKey: chosen.key });
  return { projectKey: chosen.key, triage: true };
}

async function getCreateIssueTypeId(projectKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const json = await readJson(res);
  const types = (json.issueTypes || json.values || []).filter((t) => !t.subtask);
  const preferred = ['Task', 'Story', 'Bug'];
  const chosen =
    types.find((t) => preferred.includes(t.name)) || types.find((t) => t.name !== 'Epic') || types[0];
  if (!chosen) throw new Error('no_issue_type');
  return chosen.id;
}

// Look for an already-created incident (handles a create whose response we lost).
async function findExistingIncidentKey(projectKey, label) {
  const jql = `project = "${projectKey}" AND labels = "${label}"`;
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, fields: ['key'], maxResults: 5 }),
  });
  if (!res.ok) return null;
  const issues = (await readJson(res)).issues || [];
  return issues[0] ? issues[0].key : null;
}

function descriptionAdf(event, triage) {
  const lines = [
    `Service: ${event.assetId}`,
    `Environment: ${event.environment}`,
    `Signal: ${event.signalType} (${event.status})`,
    `Severity: ${event.severity || 'unspecified'}`,
    triage ? 'Ownership: UNMAPPED — routed to triage (no owner guessed).' : 'Ownership: mapped asset.',
  ];
  if (event.summary) lines.push(`Summary: ${event.summary}`);
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: lines.join('\n') }],
      },
    ],
  };
}

async function createIncidentIssue({ projectKey, issueTypeId, summary, description, label }) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueTypeId },
        summary,
        description,
        labels: [label],
      },
    }),
  });
  const json = await readJson(res);
  if (!res.ok) throw new Error(`jira_create_failed:${res.status}:${JSON.stringify(json).slice(0, 200)}`);
  return json.key;
}

async function setIssueMarker(issueKey, marker) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/properties/signalgraph`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(marker),
  });
  return res.ok;
}

async function assignIssue(issueKey, accountId) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/assignee`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
  });
  return res.ok;
}

// Attach the mapped Confluence runbook as evidence (title + link only; we do not
// copy restricted page bodies into the incident). Idempotent per incident/page.
async function ensureRunbookEvidence(incident, asset) {
  if (!asset || !asset.runbookPageId) return;
  const evidenceId = `runbook-${asset.runbookPageId}`;
  const existing = await repo.listEvidence(incident.key);
  if (existing.some((e) => e && e.id === evidenceId)) return;
  try {
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/pages/${asset.runbookPageId}?body-format=storage`);
    if (!res.ok) return;
    const page = await readJson(res);
    await repo.addEvidence(incident.key, {
      id: evidenceId,
      kind: 'runbook',
      summary: `${page.title || 'Runbook'} (page ${asset.runbookPageId})`,
      provenance: 'Confluence',
      pageId: String(asset.runbookPageId),
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    console.error('[routing] runbook_evidence_failed', String(e));
  }
}

// Persist monitor-provided evidence (e.g. version drift / security findings) on the
// incident. Keyed by eventId so distinct observations are recorded once; the latest
// summary is also mirrored as a stable "latest" record for the incident.
async function ensureMonitorEvidence(incident, event) {
  if (!event || !event.evidence) return;
  try {
    const base = {
      kind: event.signalType || 'signal',
      summary: event.summary || event.signalType || 'Monitor signal',
      provenance: `monitor:${event.source || 'unknown'}`,
      observedAt: event.observedAt || new Date().toISOString(),
      data: event.evidence,
    };
    await repo.addEvidence(incident.key, { id: `signal-${event.eventId}`, ...base });
    await repo.addEvidence(incident.key, { id: `signal-latest-${event.signalType || 'signal'}`, ...base, latestEventId: event.eventId });
  } catch (e) {
    console.error('[routing] monitor_evidence_failed', String(e));
  }
}

// Ensure a single Jira incident exists for the correlation and keep the local
// incident record in sync. Returns the incident record.
export async function routeIncident(event, correlation) {
  const now = new Date().toISOString();
  const asset = await repo.getAsset(event.assetId);

  // Already linked: touch the incident, no new Jira write.
  if (correlation.incidentKey) {
    const existing = await repo.getIncident(correlation.incidentKey);
    if (existing) {
      const updated = {
        ...existing,
        lastSeen: correlation.lastSeen || event.observedAt || now,
        occurrenceCount: correlation.occurrenceCount,
        state: correlation.state === 'recovered' ? 'recovered' : existing.state,
        severity: event.severity || existing.severity,
        summary: event.summary || existing.summary,
        signalType: event.signalType || existing.signalType,
      };
      await repo.putIncident(updated);
      await ensureRunbookEvidence(updated, asset);
      await ensureMonitorEvidence(updated, event);
      return updated;
    }
  }

  const { projectKey, triage } = await resolveProjectKey(asset);
  const label = labelForFingerprint(correlation.fingerprint);

  let issueKey = await findExistingIncidentKey(projectKey, label);
  if (!issueKey) {
    const issueTypeId = await getCreateIssueTypeId(projectKey);
    const summary = `[${event.severity || 'signal'}] ${event.assetId}: ${event.summary || event.signalType}`;
    issueKey = await createIncidentIssue({
      projectKey,
      issueTypeId,
      summary,
      description: descriptionAdf(event, triage),
      label,
    });
    await setIssueMarker(issueKey, {
      fingerprint: correlation.fingerprint,
      source: event.source,
      assetId: event.assetId,
      createdAt: now,
    });
    if (asset && asset.ownerAccountId) {
      await assignIssue(issueKey, asset.ownerAccountId);
    }
  }

  const updatedCorrelation = { ...correlation, incidentKey: issueKey };
  await repo.putCorrelation(updatedCorrelation);

  const incident = {
    key: issueKey,
    fingerprint: correlation.fingerprint,
    assetId: event.assetId,
    projectKey,
    state: correlation.state === 'recovered' ? 'recovered' : 'investigating',
    severity: event.severity,
    summary: event.summary || event.signalType,
    signalType: event.signalType,
    ownerAccountId: (asset && asset.ownerAccountId) || null,
    triage,
    firstSeen: correlation.firstSeen,
    lastSeen: correlation.lastSeen || event.observedAt || now,
    occurrenceCount: correlation.occurrenceCount,
  };
  await repo.putIncident(incident);
  await ensureRunbookEvidence(incident, asset);
  await ensureMonitorEvidence(incident, event);
  return incident;
}
