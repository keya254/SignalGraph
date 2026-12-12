import * as repo from './repo';
import { getIncidentContext } from './explorer';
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

// Pre-digested overview for the SignalGraph project-page landing view and the
// global Operations page: for each active incident — what happened, what's
// affected, what's been done (tasks), and the remedy/next steps — plus the
// fleet, business-impact and report aggregates derived from the same
// recorded data. Task drag-management itself lives on Jira's native Board.
//
// `canView` (optional async predicate on issue key) restricts every incident
// that feeds the payload — cards, fleet status and reports alike — so a user
// never sees aggregates computed from issues they cannot open.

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

  const enrich = async (incident) => {
    const ctx = await getIncidentContext(incident.key).catch(() => null);
    const briefing = (ctx && ctx.briefing) || {};
    const tasks = ((ctx && ctx.tasks) || []).filter(
      (task) =>
        !(
          task.status === 'pending-approval' &&
          (task.recoveryOnly === true || task.templateKey === 'advertiser-all-clear') &&
          incident.state !== 'recovered'
        )
    );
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

  const fleet = deriveFleetHealth(assets, incidents);
  // KPI aggregates cover ALL active incidents (not only the enriched top 6):
  // ad schedules are derived straight from recorded evidence and task counts
  // straight from task records, so totals stay exact without enriching every
  // incident's full graph context.
  const impactInputs = await Promise.all(
    activeRaw.map(async (incident) => {
      const ev = await repo.listEvidence(incident.key).catch(() => []);
      const scope = deriveDemoScope(
        (ev || [])
          .filter((item) => item && item.data)
          .map((item) => ({ data: item.data, observedAt: item.observedAt || item.fetchedAt || null }))
      );
      return { affected: { adSchedule: (scope && scope.adSchedule) || [] } };
    })
  );
  const businessImpact = deriveBusinessImpact(impactInputs);
  const allActiveTasks = (
    await Promise.all(
      activeRaw.map(async (incident) => {
        const rows = await repo.listTasks(incident.key).catch(() => []);
        return (rows || []).filter(
          (task) =>
            !(
              task.status === 'pending-approval' &&
              (task.recoveryOnly === true || task.templateKey === 'advertiser-all-clear') &&
              incident.state !== 'recovered'
            )
        );
      })
    )
  ).flat();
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
