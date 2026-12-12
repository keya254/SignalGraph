import * as repo from './lib/repo';
import { decideVerification } from './lib/verification.mjs';
import { addComment, getIssueStatus, syncIssueStatusForIncidentState } from './lib/jiraIssues';

// Jira Automation webhook target: when a human transitions a SignalGraph
// incident to Done, Jira sends {issueKey, toStatus} here (with the
// X-SignalGraph-Secret header matching the SG_JIRA_WEBHOOK_SECRET Forge
// variable). SignalGraph verifies against monitoring signals:
//  - recovery signal received  -> confirm the clear (issue stays Done)
//  - no recovery signal yet    -> reopen the issue and comment why
// Communication tasks never come through here — they are human-attested
// via proposal approval in the app.

function json(statusCode, payload) {
  return {
    statusCode,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify(payload),
  };
}

function headerValue(headers, name) {
  if (!headers) return null;
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() === name) return Array.isArray(value) ? value[0] : value;
  }
  return null;
}

export async function trigger(event) {
  const secret = process.env.SG_JIRA_WEBHOOK_SECRET;
  if (!secret) return json(503, { error: 'webhook_secret_not_configured' });
  if (headerValue(event && event.headers, 'x-signalgraph-secret') !== secret) {
    return json(401, { error: 'invalid_secret' });
  }

  let body = {};
  try {
    body = JSON.parse((event && event.body) || '{}');
  } catch {
    return json(400, { error: 'invalid_json' });
  }
  const issueKey =
    body.issueKey || (body.issue && body.issue.key) || body.issue_key || body.key || null;
  if (!issueKey) return json(400, { error: 'missing_issueKey' });

  const incident = await repo.getIncident(issueKey);
  if (!incident) return json(200, { ignored: true, reason: 'not_a_signalgraph_incident', issueKey });

  const correlation = incident.fingerprint ? await repo.getCorrelation(incident.fingerprint) : null;
  const decision = decideVerification({ incident, correlation });

  if (decision.action === 'confirm') {
    const sync = await syncIssueStatusForIncidentState(issueKey, 'recovered').catch((e) => ({ action: 'sync_failed', error: String(e) }));
    await addComment(issueKey, `SignalGraph verification: ${decision.detail} This issue is cleared.`).catch(() => {});
    await repo.addAudit({
      operationId: `verify-confirm-${issueKey}-${Date.now()}`,
      action: 'verify.confirmed',
      incidentKey: issueKey,
      assetId: incident.assetId,
      result: 'confirmed',
      timestamp: new Date().toISOString(),
    }).catch(() => {});
    return json(200, { action: 'confirmed', issueKey, reason: decision.reason, sync });
  }

  if (decision.action === 'reopen') {
    const reopenNumber = decision.reopenNumber || (Number(incident.verificationReopens) || 0) + 1;
    await repo.putIncident({
      ...incident,
      verificationReopens: reopenNumber,
      lastReopenedAt: new Date().toISOString(),
    }).catch(() => {});
    const sync = await syncIssueStatusForIncidentState(issueKey, 'investigating').catch((e) => ({ action: 'sync_failed', error: String(e) }));
    await addComment(issueKey, `SignalGraph verification: ${decision.detail} Reopened — please keep working the linked tasks; SignalGraph will clear this automatically once monitoring confirms recovery.`).catch(() => {});
    // Interconnected work that was marked done (screen restored / heartbeat
    // tested / proof-of-play verified) is only true if monitoring agrees —
    // reopen any linked tasks currently sitting in Done.
    const reopenedTasks = [];
    const tasks = await repo.listTasks(issueKey).catch(() => []);
    for (const task of tasks || []) {
      if (!task || !task.issueKey) continue;
      const st = await getIssueStatus(task.issueKey).catch(() => null);
      if (!st || st.category !== 'done') continue;
      const taskSync = await syncIssueStatusForIncidentState(task.issueKey, 'investigating').catch(() => null);
      if (taskSync && taskSync.action === 'reopened') {
        await addComment(
          task.issueKey,
          `Reopened by SignalGraph verification of ${issueKey}: ${decision.detail} This task was marked done, but monitoring has not confirmed recovery yet — please re-check it.`
        ).catch(() => {});
        await repo.putTask({
          ...task,
          reopenCount: (Number(task.reopenCount) || 0) + 1,
          lastReopenedAt: new Date().toISOString(),
        }).catch(() => {});
        reopenedTasks.push(task.issueKey);
      }
    }
    await repo.addAudit({
      operationId: `verify-reopen-${issueKey}-${Date.now()}`,
      action: 'verify.reopened',
      incidentKey: issueKey,
      assetId: incident.assetId,
      result: 'reopened',
      timestamp: new Date().toISOString(),
    }).catch(() => {});
    return json(200, { action: 'reopened', issueKey, reason: decision.reason, reopenNumber, reopenedTasks, sync });
  }

  return json(200, { action: decision.action, issueKey, reason: decision.reason });
}
