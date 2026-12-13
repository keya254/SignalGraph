import { runAllProbes } from './lib/probes';
import { ensureAsset, ensureSource, getIncident, listCorrelations, listIncidents, putAsset, repoSelfTest } from './lib/repo';
import { getIncidentContext } from './lib/explorer';
import { approveProposal, createProposal } from './lib/approvals';
import { simulate } from './lib/simulator';
import { run as agentRun } from './agents/context';
import { getGraphConfig, setGraphConfig } from './lib/teamworkGraph';
import { getBoard } from './lib/board';
import { getOverview } from './lib/overview';
import { createSource, rotateSource } from './lib/sources';
import { DEMO_PROJECT_KEY, DEMO_RUNBOOK_PAGE_ID } from './lib/demoConfig.mjs';

// Web trigger handler: runs integration probes, a storage self-test, and seeds a
// 'simulator' source so we can sign test events against the intake trigger.
// Pass ?issueKey=OPS-123 to also preview the Incident Explorer payload.
// Web triggers have no signed-in user, so all calls use api.asApp().
//
// Packaging hardening: this trigger is a DEV tool. It only runs when the
// SG_DIAGNOSTICS=1 environment variable is set in the deployed environment
// (set it on development; never set it on the production/Marketplace
// environment). Without it the trigger is inert, so a Marketplace package
// cannot be driven (simulated events, proposals) by anyone holding its URL.
// The simulator source secret is also never returned in the response.
export async function trigger(event) {
  if (process.env.SG_DIAGNOSTICS !== '1') {
    return {
      error: 'diagnostics_disabled',
      hint: 'Set the SG_DIAGNOSTICS=1 Forge variable in this environment to enable dev diagnostics.',
    };
  }
  const probes = await runAllProbes();

  let repo;
  try {
    repo = await repoSelfTest();
  } catch (e) {
    repo = { ok: false, error: String(e) };
  }

  let simulatorSource;
  try {
    const source = await ensureSource('simulator');
    simulatorSource = source
      ? {
          sourceId: source.sourceId,
          enabled: source.enabled,
          keyId: source.keyId,
          mappingVersion: source.mappingVersion,
          createdAt: source.createdAt,
          hasSecret: Boolean(source.secret),
        }
      : null;
  } catch (e) {
    simulatorSource = { error: String(e) };
  }

  let demoAsset;
  try {
    demoAsset = await ensureAsset('smartad-screen-01', {
      projectKey: DEMO_PROJECT_KEY,
      runbookPageId: DEMO_RUNBOOK_PAGE_ID,
      impactedServices: [],
    });
    if (demoAsset && !demoAsset.error && demoAsset.runbookPageId !== DEMO_RUNBOOK_PAGE_ID) {
      demoAsset = await putAsset({ ...demoAsset, runbookPageId: DEMO_RUNBOOK_PAGE_ID });
    }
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
      summary: i.summary || null,
      lastSeen: i.lastSeen || null,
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
    if (qp.overview && qp.overview[0]) {
      actionResult = await getOverview();
    }
    if (qp.board && qp.board[0]) {
      actionResult = await getBoard();
    }
    if (qp.agent && qp.agent[0]) {
      actionResult = await agentRun({ issueKey: qp.agent[0] });
    }
    if (qp.setGraphKey && qp.setGraphKey[0]) {
      actionResult = await setGraphConfig({ queryKey: qp.setGraphKey[0] });
    }
    if (qp.providerSource && qp.providerSource[0]) {
      const provider = qp.providerSource[0];
      if (!['alertmanager', 'grafana'].includes(provider)) throw new Error('provider_must_be_alertmanager_or_grafana');
      const sourceId = `provider-test-${provider}`;
      let created;
      try {
        created = await rotateSource(sourceId, 'diagnostics');
      } catch {
        created = await createSource({ sourceId, name: `Provider test ${provider}`, provider }, 'diagnostics');
      }
      // Dev-only: the provider needs the secret to authenticate its webhook.
      actionResult = { sourceId, provider, keyId: created.keyId, secret: created.secret };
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
