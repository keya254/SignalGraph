import * as repo from './repo';
import {
  deriveBusinessImpact,
  deriveFleetHealth,
  deriveReportMetrics,
  isHighPriority,
  priorityLabel,
  sortByPriority,
  incidentCategory,
} from './dashboardView.mjs';
import { deriveDemoScope } from './demoScope.mjs';
import { deriveBriefing } from './briefing.mjs';
import { deriveServiceHealth, latestObservation } from './nodeHealth.mjs';
import { assessServices } from './impactAssessment.mjs';

// Pre-digested overview for the SignalGraph project-page landing view and the
// global Operations page: for each active incident — what happened, what's
// affected, what's been done (tasks), and the remedy/next steps — plus the
// fleet, business-impact and report aggregates derived from the same
// recorded data. Task drag-management itself lives on Jira's native Board.
//
// `canView` (optional async predicate on issue key) restricts every incident
// that feeds the payload — cards, fleet status and reports alike — so a user
// never sees aggregates computed from issues they cannot open.
//
// Performance: cards are enriched with a LIGHT path (KVS reads + pure
// derivations only). The full incident context (`explorer.getIncidentContext`)
// additionally builds the React Flow graph and queries Teamwork Graph per
// incident — measured at ~10s per incident live, which made the landing page
// take ~12s for 3 incidents. The overview needs only the briefing, which
// `deriveBriefing` can compute from a minimal stub graph (service + runbook +
// impact nodes) built from the asset mapping and evidence-based assessments.
// The full workspace still uses the complete context.

const isStaleRecoveryTask = (task, incident) =>
  task.status === 'pending-approval' &&
  (task.recoveryOnly === true || task.templateKey === 'advertiser-all-clear') &&
  incident.state !== 'recovered';

async function loadBundle(incident) {
  const [evidence, tasksRaw, asset, correlation] = await Promise.all([
    repo.listEvidence(incident.key).catch(() => []),
    repo.listTasks(incident.key).catch(() => []),
    incident.assetId ? repo.getAsset(incident.assetId).catch(() => null) : null,
    incident.fingerprint ? repo.getCorrelation(incident.fingerprint).catch(() => null) : null,
  ]);
  const demoScope = deriveDemoScope(
    (evidence || [])
      .filter((item) => item && item.data)
      .map((item) => ({ data: item.data, observedAt: item.observedAt || item.fetchedAt || null }))
  );
  const tasks = (tasksRaw || []).filter((task) => !isStaleRecoveryTask(task, incident));
  return { evidence: evidence || [], tasksRaw: tasksRaw || [], tasks, asset: asset || null, correlation: correlation || null, demoScope };
}

function stubGraph({ incident, asset, derived, assessments }) {
  const nodes = [
    {
      id: 'service',
      data: {
        label: `Service (affected): ${incident.assetId || ''}\n${derived.health} · SignalGraph intake event`,
        meta: {
          health: derived.health,
          observedStatus: derived.observedStatus ?? null,
          observationSummary: derived.observationSummary || null,
          teamRef: (asset && asset.teamRef) || null,
          runbookPageId: (asset && asset.runbookPageId) || null,
        },
      },
    },
  ];
  if (asset && asset.runbookPageId) {
    nodes.push({ id: 'runbook', data: { label: `Runbook: page ${asset.runbookPageId}\nx · Confluence`, meta: { runbookPageId: asset.runbookPageId } } });
  }
  (assessments || []).forEach((a, i) => {
    const prefix = a.status === 'affected' ? 'Affected' : a.status === 'working' ? 'Working' : 'No signal';
    nodes.push({
      id: `impact-${i}`,
      data: { label: `${prefix}: ${a.externalId}${a.teamRef ? ` (${a.teamRef})` : ''}\nx · y`, meta: { teamRef: a.teamRef || null } },
    });
  });
  return { nodes, edges: [] };
}

export async function getOverview(options = {}) {
  const canView = typeof options.canView === 'function' ? options.canView : null;
  const [rawIncidents, assets, sources] = await Promise.all([
    repo.listIncidents().catch(() => []),
    repo.listAssets().catch(() => []),
    repo.listSources().catch(() => []),
  ]);

  let incidents = (rawIncidents || []).filter(Boolean);
  if (canView) {
    const visible = await Promise.all(
      incidents.map(async (i) => ((await canView(i.key).catch(() => false)) ? i : null))
    );
    incidents = visible.filter(Boolean);
  }
  incidents = sortByPriority(incidents);

  const activeRaw = incidents.filter((i) => i.state && i.state !== 'recovered');
  const recoveredRaw = incidents.filter((i) => i.state === 'recovered');

  // One light bundle per active incident, reused for cards AND aggregates
  // (previously evidence/tasks were read twice, plus a full graph context).
  const bundles = new Map();
  await Promise.all(
    activeRaw.map(async (incident) => {
      bundles.set(incident.key, await loadBundle(incident));
    })
  );

  const enrich = async (incident) => {
    const bundle = bundles.get(incident.key) || { tasks: [], demoScope: null, asset: null, correlation: null, evidence: [] };
    const { asset, correlation, demoScope, tasks } = bundle;
    const derived = deriveServiceHealth(latestObservation(bundle.evidence), Date.now());
    const impactedIds = ((asset && asset.impactedServices) || [])
      .map((svc) => (typeof svc === 'string' ? svc : svc && svc.externalId))
      .filter(Boolean);
    const impactedAssets = await Promise.all(
      impactedIds.map((externalId) => repo.getAsset(externalId).catch(() => null))
    );
    const assessments = assessServices({
      incident,
      impactedAssets: impactedIds.map((externalId, i) => ({ externalId, ...(impactedAssets[i] || {}) })),
      incidents,
    });
    const briefing = deriveBriefing({
      incident,
      correlation,
      tasks: bundle.tasksRaw,
      demoScope,
      graph: stubGraph({ incident, asset, derived, assessments }),
      impactAssessments: assessments,
    });
    const taskProgress = {
      created: tasks.filter((t) => t.status === 'created').length,
      pendingApproval: tasks.filter((t) => t.status === 'pending-approval').length,
      failed: tasks.filter((t) => t.status === 'failed').length,
      total: tasks.length,
    };
    const ads = (briefing.affected && briefing.affected.adSchedule) || [];
    const impact = deriveBusinessImpact([{ affected: { adSchedule: ads } }]);
    return {
      key: incident.key,
      assetId: incident.assetId || null,
      category: incidentCategory(incident),
      headline: briefing.headline || incident.summary || incident.key,
      state: incident.state || null,
      severity: incident.severity || null,
      priorityLabel: priorityLabel(incident.severity),
      environment: incident.environment || null,
      owner: briefing.owner || null,
      problem: briefing.problem || null,
      affected: briefing.affected || null,
      occurrenceCount: (briefing.problem && briefing.problem.occurrenceCount) || incident.occurrenceCount || 0,
      slaDueAt: incident.slaDueAt || null,
      firstSeen: incident.firstSeen || null,
      lastSeen: incident.lastSeen || null,
      verificationReopens: Number(incident.verificationReopens) || 0,
      taskProgress,
      impact: impact.hasData
        ? { campaigns: impact.campaignsAffected, clients: impact.clientsAffected, plays: impact.scheduledPlays, valueKES: impact.valueKES }
        : null,
      tasks: tasks.map((t) => ({
        title: t.summary,
        status: t.status,
        issueKey: t.issueKey || null,
        assigneeDisplayName: t.assigneeDisplayName || null,
        role: t.role || null,
        templateKey: t.templateKey || null,
      })),
      nextSteps: ((briefing.startHere || []).slice(0, 3)).map((s) => ({ kind: s.kind, title: s.title })),
    };
  };

  const [activeEnriched, recoveredEnriched] = await Promise.all([
    Promise.all(activeRaw.slice(0, 6).map(enrich)),
    Promise.all(
      recoveredRaw.slice(0, 3).map(async (incident) => ({
        key: incident.key,
        assetId: incident.assetId || null,
        summary: incident.summary || null,
        lastSeen: incident.lastSeen || null,
      }))
    ),
  ]);

  const fleetHeartbeats = {};
  await Promise.all(
    (assets || []).map(async (asset) => {
      if (!asset || !asset.externalId) return;
      const hb = await repo.getAssetHeartbeat(asset.externalId).catch(() => null);
      if (hb) fleetHeartbeats[asset.externalId] = hb;
    })
  );
  const fleet = deriveFleetHealth(assets, incidents, Date.now(), fleetHeartbeats);
  // KPI aggregates cover ALL active incidents (not only the enriched top 6),
  // from the same bundles — totals stay exact with no extra reads.
  const businessImpact = deriveBusinessImpact(
    activeRaw.map((incident) => {
      const b = bundles.get(incident.key);
      return { affected: { adSchedule: (b && b.demoScope && b.demoScope.adSchedule) || [] } };
    })
  );
  const allActiveTasks = activeRaw.flatMap((incident) => (bundles.get(incident.key) || {}).tasks || []);
  // Reports need occurrence counts on the raw records; briefing carries them
  // per enriched incident, so merge those in for the duplicate-suppression metric.
  const occurrenceByKey = Object.fromEntries(activeEnriched.map((i) => [i.key, i.occurrenceCount]));
  const reportIncidents = incidents.map((i) => ({ ...i, occurrenceCount: occurrenceByKey[i.key] || i.occurrenceCount }));
  const reports = deriveReportMetrics(reportIncidents);

  return {
    active: activeEnriched,
    recovered: recoveredEnriched,
    fleet,
    businessImpact,
    reports,
    monitoring: {
      enabledSources: (sources || []).filter((s) => s && s.enabled !== false).length,
      configuredSources: (sources || []).filter(Boolean).length,
    },
    counts: {
      activeIncidents: activeRaw.length,
      highPriorityActive: activeRaw.filter((i) => isHighPriority(i.severity)).length,
      recoveredTotal: recoveredRaw.length,
      totalIncidents: incidents.length,
      tasksCreated: allActiveTasks.filter((t) => t.status === 'created').length,
      awaitingApproval: allActiveTasks.filter((t) => t.status === 'pending-approval').length,
      tasksFailed: allActiveTasks.filter((t) => t.status === 'failed').length,
    },
  };
}
