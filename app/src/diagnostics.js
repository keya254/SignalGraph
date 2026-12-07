import { runAllProbes } from './lib/probes';
import { ensureAsset, ensureSource, getIncident, listCorrelations, listIncidents, repoSelfTest } from './lib/repo';
import { getIncidentContext } from './lib/explorer';
import { approveProposal, createProposal } from './lib/approvals';
import { simulate } from './lib/simulator';
import { run as agentRun } from './agents/context';
import { getGraphConfig, setGraphConfig } from './lib/teamworkGraph';

// Web trigger handler: runs integration probes, a storage self-test, and seeds a
// 'simulator' source so we can sign test events against the intake trigger.
// Pass ?issueKey=OPS-123 to also preview the Incident Explorer payload.
// Web triggers have no signed-in user, so all calls use api.asApp().
export async function trigger(event) {
  const probes = await runAllProbes();

  let repo;
  try {
    repo = await repoSelfTest();
  } catch (e) {
    repo = { ok: false, error: String(e) };
  }

  let simulatorSource;
  try {
    simulatorSource = await ensureSource('simulator');
  } catch (e) {
    simulatorSource = { error: String(e) };
  }

  let demoAsset;
  try {
    demoAsset = await ensureAsset('payments-api-prod', {
      projectKey: 'MOBL',
      runbookPageId: '262295',
      impactedServices: ['checkout-service', 'storefront-web', 'order-events'],
    });
  } catch (e) {
    demoAsset = { error: String(e) };
  }

  let correlations = [];
  try {
    const all = await listCorrelations();
    correlations = all
      .filter(Boolean)
      .map((c) => ({
        fingerprint: c.fingerprint,
        occurrenceCount: c.occurrenceCount,
        state: c.state,
        assetId: c.sample && c.sample.assetId,
      }));
  } catch (e) {
    correlations = [{ error: String(e) }];
  }

  let incidents = [];
  try {
    incidents = (await listIncidents()).map((i) => ({
      key: i.key,
      assetId: i.assetId,
      state: i.state,
      severity: i.severity,
      triage: i.triage,
      occurrenceCount: i.occurrenceCount,
    }));
  } catch (e) {
    incidents = [{ error: String(e) }];
  }

  const issueKey =
    event && event.queryParameters && event.queryParameters.issueKey && event.queryParameters.issueKey[0];
  let explorer = null;
  if (issueKey) {
    try {
      explorer = await getIncidentContext(issueKey);
    } catch (e) {
      explorer = { error: String(e) };
    }
  }

  const qp = (event && event.queryParameters) || {};
  let actionResult = null;
  try {
    if (qp.propose && qp.propose[0]) {
      const issueKey = qp.propose[0];
      const inc = await getIncident(issueKey);
      actionResult = await createProposal({
        issueKey,
        payload: {
          projectKey: inc && inc.projectKey,
          summary: `Security remediation for ${(inc && inc.assetId) || issueKey}`,
          description: `Approved remediation for ${issueKey} created via SignalGraph.`,
        },
      });
    }
    if (qp.approve && qp.approve[0]) {
      actionResult = await approveProposal(qp.approve[0], { actorAccountId: 'diagnostics' });
    }
    if (qp.simulate && qp.simulate[0]) {
      actionResult = await simulate(qp.simulate[0]);
    }
    if (qp.agent && qp.agent[0]) {
      actionResult = await agentRun({ issueKey: qp.agent[0] });
    }
    if (qp.setGraphKey && qp.setGraphKey[0]) {
      actionResult = await setGraphConfig({ queryKey: qp.setGraphKey[0] });
    }
    if (qp.graphconfig) {
      actionResult = await getGraphConfig();
    }
  } catch (e) {
    actionResult = { error: String(e) };
  }

  const body = {
    at: new Date().toISOString(),
    probes,
    repo,
    simulatorSource,
    demoAsset,
    correlations,
    incidents,
    ...(explorer ? { explorer } : {}),
    ...(actionResult ? { actionResult } : {}),
  };
  console.log('[diagnostics]', JSON.stringify({ at: body.at, repo: body.repo, source: simulatorSource.sourceId, correlations: correlations.length }));
  return {
    statusCode: 200,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify(body, null, 2),
  };
}
