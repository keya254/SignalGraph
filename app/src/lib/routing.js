import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import * as repo from './repo';
import { getRoutingConfig } from './routingConfig';
import { resolveRouteFromRules } from './routingRules.mjs';
import { distributeTasks } from './taskDistribution';
import { addWatchers, resolveAssignment } from './assignments';
import { closeLinkedTasksOnRecovery, reopenDoneLinkedTasks, syncIssueStatusForIncidentState } from './jiraIssues';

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

const FORGE_APP_ID = 'cfc29081-e319-4da1-9121-0c2ea0db69bf';
// Forge environment ID for the installation serving this link. Set the
// SG_FORGE_ENV_ID Forge variable per environment for production installs;
// the development environment ID is the demo fallback.
const FORGE_ENV_ID = process.env.SG_FORGE_ENV_ID || 'dd6802cc-f855-4b56-a55e-81b3153d4f9d';

function workspacePathFor(projectKey) {
  if (!projectKey) return null;
  return `/jira/software/projects/${projectKey}/apps/${FORGE_APP_ID}/${FORGE_ENV_ID}/incident/INCIDENT_KEY`;
}

const adfText = (text, marks) => ({ type: 'text', text: String(text), ...(marks ? { marks } : {}) });
const adfPara = (content) => ({ type: 'paragraph', content: Array.isArray(content) ? content : [adfText(content)] });
const adfHeading = (text) => ({ type: 'heading', attrs: { level: 3 }, content: [adfText(text)] });
const adfBullet = (text) => ({ type: 'listItem', content: [adfPara(text)] });
const adfBullets = (items) => ({ type: 'bulletList', content: items.map(adfBullet) });

// Pre-digested incident description: a responder opening this Jira issue gets
// what happened, what's affected, who owns it and the next steps right here —
// the SignalGraph workspace (linked first) is for the graph/evidence depth.
function descriptionAdf(event, triage, asset, resolved) {
  const evidence = (event && event.evidence) || {};
  const projectKey = (resolved && resolved.projectKey) || (asset && asset.projectKey) || '';
  const workspacePath = workspacePathFor(projectKey);
  const content = [];

  content.push(
    adfPara([
      adfText('SignalGraph briefing (what happened · affected items · start-here steps): ', [{ type: 'strong' }]),
      ...(workspacePath
        ? [adfText('Open the full SignalGraph incident workspace', [{ type: 'link', attrs: { href: workspacePath } }])]
        : [adfText('open the SignalGraph tab at the top of this project')]),
      adfText(' — or scroll to the SignalGraph Explorer panel on this issue.'),
    ])
  );

  content.push(adfHeading('What happened'));
  const whatLines = [
    event.summary || `${event.assetId} reported ${event.signalType}`,
    `Service: ${event.assetId}${evidence.screenLocation ? ` (${evidence.screenLocation})` : ''} · Environment: ${event.environment || 'production'}`,
    `Signal: ${event.signalType} (${event.status}) · Severity: ${event.severity || 'unspecified'} · First seen: ${event.observedAt || 'see workspace'}`,
  ];
  if (evidence.expectedPlaysToday != null) {
    whatLines.push(
      `Proof-of-play today: ${evidence.playsConfirmedToday ?? 0} confirmed of ${evidence.expectedPlaysToday} expected plays`
    );
  }
  content.push(adfPara(whatLines.join('\n')));

  content.push(adfHeading("What's affected"));
  if (Array.isArray(evidence.adSchedule) && evidence.adSchedule.length) {
    const items = evidence.adSchedule.slice(0, 8).map(
      (ad) =>
        `${ad.campaign || 'Campaign'} (${ad.client || 'unknown client'}): ${ad.playsBookedToday ?? '?'} plays booked today` +
        `${ad.valueKES != null ? `, KES ${Number(ad.valueKES).toLocaleString()} booked value` : ''}` +
        `${ad.window ? `, window ${ad.window}` : ''} — not playing while this screen is dark`
    );
    items.push('Notify these advertisers — the approval-gated follow-up task below prepares the message.');
    content.push(adfBullets(items));
  } else if (evidence.pendingApplications != null) {
    content.push(
      adfPara(
        `Campaign applications waiting review: ${evidence.pendingApplications} (oldest waiting ${evidence.oldestApplicationMinutes ?? '?'} minutes). Screens keep playing the current playlist; submissions/review intake is what is affected.`
      )
    );
  } else {
    content.push(adfPara('No quantified downstream impact in this signal. Per-service impact is assessed in the SignalGraph workspace from each service\'s own signal.'));
  }

  content.push(adfHeading('Who owns this'));
  const ownerBits = [
    triage
      ? 'UNMAPPED — routed to triage (no owner guessed). An admin must map this service to a team/owner.'
      : 'Ownership: mapped asset/rule.',
  ];
  if (resolved && resolved.assigneeDisplayName) ownerBits.push(`Assigned to: ${resolved.assigneeDisplayName}`);
  if (asset && asset.teamRef) ownerBits.push(`Team: ${asset.teamRef}`);
  if (resolved && resolved.assigneeGroup) ownerBits.push(`Assignee group: ${resolved.assigneeGroup}`);
  if (resolved && resolved.ruleId) ownerBits.push(`Routing rule: ${resolved.ruleId} (${resolved.rationale})`);
  if (resolved && resolved.slaMinutes) ownerBits.push(`Response SLA: ${resolved.slaMinutes} minutes`);
  content.push(adfPara(ownerBits.join('\n')));

  content.push(adfHeading('Next steps'));
  content.push(
    adfBullets([
      'Follow the linked follow-up tasks on this issue (linked work items) — technical tasks are auto-assigned to the owning team.',
      asset && asset.runbookPageId ? `Runbook: Confluence page ${asset.runbookPageId} (attached as evidence in SignalGraph).` : 'No runbook configured for this service.',
      'How this clears: SignalGraph verifies against monitoring. When the recovery signal arrives this issue is cleared automatically. If you mark Done before monitoring confirms recovery, SignalGraph reopens it. Communication tasks are cleared by approving them once sent (human-attested).',
    ])
  );

  return { type: 'doc', version: 1, content };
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
  // The workspace link in the description needs the real issue key, which only
  // exists after creation — patch it in (best-effort, never fails the incident).
  try {
    const patched = JSON.parse(JSON.stringify(description).replaceAll('INCIDENT_KEY', json.key));
    if (JSON.stringify(patched) !== JSON.stringify(description)) {
      await api.asApp().requestJira(route`/rest/api/3/issue/${json.key}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { description: patched } }),
      });
    }
  } catch (e) {
    console.error('[routing] description_patch_failed', String(e));
  }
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
async function ensureRunbookEvidence(incident, asset, runbookPageIdOverride) {
  const runbookPageId = runbookPageIdOverride || (asset && asset.runbookPageId);
  if (!runbookPageId) return;
  const evidenceId = `runbook-${runbookPageId}`;
  const existing = await repo.listEvidence(incident.key);
  // Always re-fetch so a renamed/moved runbook page propagates its current
  // title instead of a stale cached summary (routing runs per alert, not per heartbeat).
  try {
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/pages/${runbookPageId}?body-format=storage`);
    if (!res.ok) return;
    const page = await readJson(res);
    await repo.addEvidence(incident.key, {
      id: evidenceId,
      kind: 'runbook',
      summary: `${page.title || 'Runbook'} (page ${runbookPageId})`,
      provenance: 'Confluence',
      pageId: String(runbookPageId),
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
  const routingConfig = await getRoutingConfig();
  const resolved = resolveRouteFromRules(routingConfig.rules, event, asset);
  const effectiveAsset = {
    ...(asset || {}),
    ownerAccountId: resolved.ownerAccountId,
    teamRef: resolved.teamRef,
    runbookPageId: resolved.runbookPageId,
    issueTypeId: resolved.issueTypeId || (asset && asset.issueTypeId),
  };

  // Already linked: touch the incident, no new Jira incident write.
  if (correlation.incidentKey) {
    const existing = await repo.getIncident(correlation.incidentKey);
    if (existing) {
      const slaMinutes = resolved.slaMinutes ?? existing.slaMinutes ?? null;
      const slaDueAt = slaMinutes
        ? new Date(Date.parse(existing.firstSeen || now) + slaMinutes * 60000).toISOString()
        : existing.slaDueAt || null;
      const ruleChanged = resolved.ruleId && resolved.ruleId !== existing.ruleId;
      let assignment = null;
      if (
        !existing.assigneeAccountId &&
        !existing.ownerAccountId &&
        (resolved.ownerAccountId || resolved.ownerEmail || resolved.assigneeGroup)
      ) {
        assignment = await resolveAssignment(resolved);
        if (assignment.assignee) {
          await assignIssue(existing.key, assignment.assignee.accountId);
        }
        await addWatchers(
          existing.key,
          assignment.watchers.map((watcher) => watcher.accountId)
        );
      }
      const updated = {
        ...existing,
        lastSeen: correlation.lastSeen || event.observedAt || now,
        occurrenceCount: correlation.occurrenceCount,
        // A genuinely newer open event reopens a recovered incident (the stale-open
        // guard lives in processing.correlate); a recovered correlation closes it.
        state:
          correlation.state === 'recovered'
            ? 'recovered'
            : existing.state === 'recovered'
              ? 'investigating'
              : existing.state,
        severity: event.severity || existing.severity,
        summary: event.summary || existing.summary,
        signalType: event.signalType || existing.signalType,
        ownerAccountId:
          (assignment && assignment.assignee && assignment.assignee.accountId) ||
          resolved.ownerAccountId ||
          existing.ownerAccountId ||
          null,
        assigneeAccountId:
          (assignment && assignment.assignee && assignment.assignee.accountId) ||
          existing.assigneeAccountId ||
          null,
        assigneeDisplayName:
          (assignment && assignment.assignee && assignment.assignee.displayName) ||
          existing.assigneeDisplayName ||
          null,
        assigneeGroup: resolved.assigneeGroup || existing.assigneeGroup || null,
        skills:
          assignment && assignment.skills.length
            ? assignment.skills
            : resolved.skills.length
              ? resolved.skills
              : existing.skills || [],
        assignmentRationale: assignment ? assignment.rationale : existing.assignmentRationale || null,
        watchers: assignment && assignment.watchers.length ? assignment.watchers : existing.watchers || [],
        teamRef: resolved.teamRef || existing.teamRef || null,
        ruleId: resolved.ruleId || existing.ruleId || null,
        routingRationale: resolved.rationale,
        slaMinutes,
        slaDueAt,
      };
      await repo.putIncident(updated);
      await ensureRunbookEvidence(updated, effectiveAsset, resolved.runbookPageId);
      await ensureMonitorEvidence(updated, event);
      await distributeTasks(updated, resolved);
      await syncIssueStatusForIncidentState(updated.key, updated.state).catch((e) =>
        console.error('[routing] status_sync_failed', String(e))
      );
      if (updated.state === 'investigating' && existing.state === 'recovered') {
        await reopenDoneLinkedTasks(
          updated.key,
          `Recovered incident reported a new outage for ${updated.assetId} — monitoring is signalling again.`
        ).catch((e) => console.error('[routing] task_reopen_failed', String(e)));
      }
      // Verified recovery: auto-close linked technical tasks (the recovery
      // signal is their completion evidence). Communication/recovery-only
      // work is excluded by the predicate in taskPlan.mjs.
      if (updated.state === 'recovered' && existing.state !== 'recovered') {
        await closeLinkedTasksOnRecovery(
          updated.key,
          `SignalGraph verified recovery for ${updated.key} (${updated.assetId}) — monitoring confirms the service is up and okay again.`
        ).catch((e) => console.error('[routing] task_autoclose_failed', String(e)));
      }
      if (ruleChanged) {
        await repo
          .addAudit({
            operationId: `route-rule-change-${updated.key}-${Date.now()}`,
            action: 'route.rule_changed',
            incidentKey: updated.key,
            assetId: event.assetId,
            ruleId: resolved.ruleId,
            rationale: resolved.rationale,
            at: now,
          })
          .catch(() => {});
      }
      return updated;
    }
  }

  let projectKey = resolved.projectKey;
  let triage = false;
  if (!projectKey) {
    const fallback = await resolveProjectKey(asset);
    projectKey = fallback.projectKey;
    triage = fallback.triage;
  }

  const issueTypeId =
    resolved.issueTypeId || (asset && asset.issueTypeId) || (await getCreateIssueTypeId(projectKey));
  // Episode-scoped label: a failure after recovery starts a new episode and
  // must file a NEW incident, not rediscover/reopen the recovered one.
  const baseLabel = labelForFingerprint(correlation.fingerprint);
  const label = correlation.episode ? `${baseLabel}-e${correlation.episode}` : baseLabel;
  const assignment = await resolveAssignment(resolved);

  let issueKey = await findExistingIncidentKey(projectKey, label);
  if (!issueKey) {
    const summary = `[${event.severity || 'signal'}] ${event.assetId}: ${event.summary || event.signalType}`;
    issueKey = await createIncidentIssue({
      projectKey,
      issueTypeId,
      summary,
      description: descriptionAdf(event, triage, effectiveAsset, { ...resolved, projectKey, assigneeDisplayName: assignment.assignee && assignment.assignee.displayName }),
      label,
    });
    await setIssueMarker(issueKey, {
      fingerprint: correlation.fingerprint,
      source: event.source,
      assetId: event.assetId,
      createdAt: now,
    });
  }
  if (assignment.assignee) {
    await assignIssue(issueKey, assignment.assignee.accountId);
  }
  await addWatchers(
    issueKey,
    assignment.watchers.map((watcher) => watcher.accountId)
  );

  const updatedCorrelation = { ...correlation, incidentKey: issueKey };
  await repo.putCorrelation(updatedCorrelation);

  const slaMinutes = resolved.slaMinutes ?? null;
  const slaDueAt = slaMinutes
    ? new Date(Date.parse(correlation.firstSeen || now) + slaMinutes * 60000).toISOString()
    : null;

  const incident = {
    key: issueKey,
    fingerprint: correlation.fingerprint,
    assetId: event.assetId,
    projectKey,
    state: correlation.state === 'recovered' ? 'recovered' : 'investigating',
    severity: event.severity,
    summary: event.summary || event.signalType,
    signalType: event.signalType,
    ownerAccountId: (assignment.assignee && assignment.assignee.accountId) || resolved.ownerAccountId || null,
    assigneeAccountId: (assignment.assignee && assignment.assignee.accountId) || null,
    assigneeDisplayName: (assignment.assignee && assignment.assignee.displayName) || null,
    assigneeGroup: resolved.assigneeGroup || null,
    skills: assignment.skills,
    assignmentRationale: assignment.rationale,
    watchers: assignment.watchers,
    teamRef: effectiveAsset.teamRef || null,
    ruleId: resolved.ruleId || null,
    routingRationale: resolved.rationale,
    slaMinutes,
    slaDueAt,
    demo: Boolean(asset && asset.demo),
    triage,
    firstSeen: correlation.firstSeen,
    lastSeen: correlation.lastSeen || event.observedAt || now,
    occurrenceCount: correlation.occurrenceCount,
  };
  await repo.putIncident(incident);
  await ensureRunbookEvidence(incident, effectiveAsset, resolved.runbookPageId);
  await ensureMonitorEvidence(incident, event);
  await distributeTasks(incident, resolved);
  await syncIssueStatusForIncidentState(incident.key, incident.state).catch((e) =>
    console.error('[routing] status_sync_failed', String(e))
  );
  await repo
    .addAudit({
      operationId: `route-${incident.key}-${Date.now()}`,
      action: 'route.incident',
      incidentKey: incident.key,
      assetId: event.assetId,
      projectKey,
      ownerAccountId: incident.ownerAccountId,
      assigneeGroup: incident.assigneeGroup,
      skills: incident.skills,
      watchers: incident.watchers.map((watcher) => watcher.accountId),
      teamRef: incident.teamRef,
      triage,
      ruleId: resolved.ruleId,
      rationale: resolved.rationale,
      taskTemplates: resolved.tasks.map((task) => task.key),
      at: now,
    })
    .catch(() => {});
  return incident;
}
