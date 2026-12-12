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
      (i) =>
        i &&
        typeof i.assetId === 'string' &&
        (i.assetId.startsWith('aquaflow-') ||
          // SmartAd incidents filed under a previous demo project (e.g. AQF
          // before the SAD project existed) are re-filed on next seed.
          (i.assetId.startsWith('smartad-') && i.projectKey && i.projectKey !== SMARTAD_DEMO_PROJECT))
    );
    const legacyKeys = new Set(legacyIncidents.map((i) => i.key));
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
