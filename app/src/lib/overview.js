import * as repo from './repo';
import { getIncidentContext } from './explorer';

// Pre-digested overview for the SignalGraph project-page landing view:
// for each active incident — what happened, what's affected, what's been
// done (tasks), and the remedy/next steps — without opening each incident.
// Task drag-management itself lives on Jira's native project Board.

export async function getOverview() {
  const incidents = ((await repo.listIncidents().catch(() => [])) || [])
    .slice()
    .sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')));

  const active = incidents.filter((i) => i.state && i.state !== 'recovered').slice(0, 6);
  const recovered = incidents.filter((i) => i.state === 'recovered').slice(0, 3);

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
    return {
      key: incident.key,
      assetId: incident.assetId || null,
      headline: briefing.headline || incident.summary || incident.key,
      state: incident.state || null,
      severity: incident.severity || null,
      owner: briefing.owner || null,
      problem: briefing.problem || null,
      affected: briefing.affected || null,
      tasks: tasks.map((t) => ({
        title: t.summary,
        status: t.status,
        issueKey: t.issueKey || null,
        assigneeDisplayName: t.assigneeDisplayName || null,
        role: t.role || null,
        templateKey: t.templateKey || null,
      })),
      nextSteps: ((briefing.startHere || []).slice(0, 3)).map((s) => ({ kind: s.kind, title: s.title })),
      verificationReopens: Number(incident.verificationReopens) || 0,
    };
  };

  const [activeEnriched, recoveredEnriched] = await Promise.all([
    Promise.all(active.map(enrich)),
    Promise.all(
      recovered.map(async (incident) => ({
        key: incident.key,
        assetId: incident.assetId || null,
        summary: incident.summary || null,
        lastSeen: incident.lastSeen || null,
      }))
    ),
  ]);

  const allTasks = activeEnriched.flatMap((i) => i.tasks);
  return {
    active: activeEnriched,
    recovered: recoveredEnriched,
    counts: {
      activeIncidents: activeEnriched.length,
      tasksCreated: allTasks.filter((t) => t.status === 'created').length,
      awaitingApproval: allTasks.filter((t) => t.status === 'pending-approval').length,
      tasksFailed: allTasks.filter((t) => t.status === 'failed').length,
    },
  };
}
