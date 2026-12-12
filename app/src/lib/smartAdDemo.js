import * as repo from './repo';
import { ensureSmartAdRoutingRules } from './routingConfig';
import { DEMO_PROJECT_KEY, runbookPageFor } from './demoConfig.mjs';
import { CAMPAIGN_APP, PLAYOUT_SCHEDULER, SCREENS } from './smartAdData.mjs';

// SmartAd Media (synthetic demo): advertisers submit campaigns in an app,
// applications are reviewed against criteria, approved ads are scheduled to
// 20 screens around Nairobi, and per-screen monitoring hardware reports
// heartbeat + proof-of-play counts.
export const SMARTAD_DEMO_PROJECT = DEMO_PROJECT_KEY;

export const SMARTAD_ASSETS = [
  ...SCREENS.map((screen) => ({
    externalId: screen.id,
    teamRef: 'Field Operations',
    criticality: 'high',
    runbookPageId: runbookPageFor(screen.id),
    // A dark screen does not take other services down; ads simply do not play
    // on it. Downstream of a screen: nothing in the estate.
    impactedServices: [],
    location: screen.location,
  })),
  {
    externalId: CAMPAIGN_APP,
    teamRef: 'Platform Engineering',
    criticality: 'high',
    runbookPageId: runbookPageFor(CAMPAIGN_APP),
    // If submissions/review are down, new ads cannot be taken or scheduled,
    // but screens keep playing the current playlist.
    impactedServices: [PLAYOUT_SCHEDULER],
  },
  {
    externalId: PLAYOUT_SCHEDULER,
    teamRef: 'Playout Scheduling',
    criticality: 'high',
    runbookPageId: runbookPageFor(PLAYOUT_SCHEDULER),
    impactedServices: SCREENS.map((s) => s.id),
  },
];

// Demo replacement cleanup: remove the previous AquaFlow demo's assets,
// incidents and correlations from app storage so the dashboard shows only
// the current company. Jira issues are closed separately by an operator.
async function purgeLegacyDemo() {
  try {
    const [assets, incidents, correlations] = await Promise.all([
      repo.listAssets().catch(() => []),
      repo.listIncidents().catch(() => []),
      repo.listCorrelations().catch(() => []),
    ]);
    const legacyIncidents = (incidents || []).filter(
      (i) => i && typeof i.assetId === 'string' && i.assetId.startsWith('aquaflow-')
    );
    const legacyKeys = new Set(legacyIncidents.map((i) => i.key));
    // SmartAd incidents filed under a previous demo project key (AQF, then SAD
    // before SMAD) are RENAMED to the current project preserving numbers
    // (SAD-4 -> SMAD-4): Jira renames issue keys server-side when the project
    // key changes, so KVS records are migrated to match instead of recreated.
    const toMigrate = (incidents || []).filter(
      (i) =>
        i &&
        typeof i.assetId === 'string' &&
        i.assetId.startsWith('smartad-') &&
        i.key &&
        i.key.includes('-') &&
        !i.key.startsWith(`${SMARTAD_DEMO_PROJECT}-`) &&
        i.projectKey !== SMARTAD_DEMO_PROJECT
    );
    for (const incident of toMigrate) {
      const newKey = `${SMARTAD_DEMO_PROJECT}-${incident.key.slice(incident.key.indexOf('-') + 1)}`;
      const [tasks, evidence, proposals] = await Promise.all([
        repo.listTasks(incident.key).catch(() => []),
        repo.listEvidence(incident.key).catch(() => []),
        repo.listProposalsForIssue(incident.key).catch(() => []),
      ]);
      await repo.putIncident({ ...incident, key: newKey, projectKey: SMARTAD_DEMO_PROJECT });
      for (const task of tasks || []) {
        await repo.putTask({ ...task, incidentKey: newKey });
        await repo.deleteTask(incident.key, task.templateKey).catch(() => {});
      }
      for (const ev of evidence || []) {
        if (ev && ev.id) {
          await repo.addEvidence(newKey, ev).catch(() => {});
          await repo.deleteEvidence(incident.key, ev.id).catch(() => {});
        }
      }
      for (const prop of proposals || []) {
        if (prop && prop.proposalId) await repo.putProposal({ ...prop, issueKey: newKey }).catch(() => {});
      }
      for (const corr of correlations || []) {
        if (corr && corr.incidentKey === incident.key) {
          await repo.putCorrelation({ ...corr, incidentKey: newKey }).catch(() => {});
        }
      }
      await repo.deleteIncident(incident.key).catch(() => {});
    }
    // Sweep: task records may still reference issue keys from a previous
    // project key (SAD-2) after a project rename (SMAD-2). Rewrite them.
    for (const incident of incidents || []) {
      if (!incident || typeof incident.assetId !== 'string' || !incident.assetId.startsWith('smartad-')) continue;
      const tasks = await repo.listTasks(incident.key).catch(() => []);
      for (const task of tasks || []) {
        if (task && typeof task.issueKey === 'string' && task.issueKey.startsWith('SAD-')) {
          await repo.putTask({ ...task, issueKey: `SMAD-${task.issueKey.slice(4)}` }).catch(() => {});
        }
      }
    }
    for (const asset of assets || []) {
      if (asset && typeof asset.externalId === 'string' && asset.externalId.startsWith('aquaflow-')) {
        await repo.deleteAsset(asset.externalId).catch(() => {});
      }
    }
    for (const incident of legacyIncidents) {
      await repo.deleteIncident(incident.key).catch(() => {});
    }
    for (const corr of correlations || []) {
      if (corr && legacyKeys.has(corr.incidentKey)) {
        await repo.deleteCorrelation(corr.fingerprint).catch(() => {});
      }
    }
  } catch (e) {
    console.error('[smartad] legacy_purge_failed', String(e));
  }
}

// Idempotent SmartAd mapping seed.
export async function ensureSmartAdDemo(actorAccountId) {
  await purgeLegacyDemo();
  const now = new Date().toISOString();
  const seeded = [];
  for (const layer of SMARTAD_ASSETS) {
    const existing = await repo.getAsset(layer.externalId);
    const record = {
      environment: 'production',
      ownerAccountId: null,
      ...(existing || {}),
      ...layer,
      projectKey: SMARTAD_DEMO_PROJECT,
      demo: true,
      company: 'SmartAd',
      verifiedAt: (existing && existing.verifiedAt) || now,
    };
    await repo.putAsset(record);
    seeded.push(layer.externalId);
  }
  const routing = await ensureSmartAdRoutingRules(actorAccountId);
  return { demo: true, company: 'SmartAd', projectKey: SMARTAD_DEMO_PROJECT, assets: seeded, rules: routing.rules.length };
}
