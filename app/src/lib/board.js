import * as repo from './repo';
import { getIssueStatus } from './jiraIssues';

// Simple board payload for the SignalGraph project-page landing view:
// incidents + their follow-up tasks as cards in To Do / In Progress / Done
// columns, derived from each Jira issue's real status category.
export async function getBoard() {
  const incidents = ((await repo.listIncidents().catch(() => [])) || [])
    .slice()
    .sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')))
    .slice(0, 20);

  const cards = await Promise.all(
    incidents.map(async (incident) => {
      const tasks = await repo.listTasks(incident.key).catch(() => []);
      const entries = [
        {
          issueKey: incident.key,
          kind: 'incident',
          parentKey: null,
          title: incident.summary || incident.assetId || incident.key,
          assetId: incident.assetId || null,
          severity: incident.severity || null,
          state: incident.state || null,
          assigneeDisplayName: incident.assigneeDisplayName || null,
          teamRef: incident.teamRef || null,
        },
        ...(tasks || []).map((task) => ({
          issueKey: task.issueKey || null,
          kind: 'task',
          parentKey: incident.key,
          title: task.summary || task.templateKey,
          assetId: incident.assetId || null,
          severity: incident.severity || null,
          state: task.status || null,
          templateKey: task.templateKey || null,
          role: task.role || null,
          assigneeDisplayName: task.assigneeDisplayName || null,
          proposalId: task.proposalId || null,
          incidentState: incident.state || null,
          teamRef: task.role || incident.teamRef || null,
        })),
      ];
      const withStatus = await Promise.all(
        entries.map(async (entry) => {
          if (!entry.issueKey) {
            // Pending-approval tasks have no Jira issue yet — they live in the
            // awaiting-approval strip, not in a board column.
            return { ...entry, column: 'approval', statusName: 'Needs approval' };
          }
          const status = await getIssueStatus(entry.issueKey).catch(() => null);
          const column = !status || status.category === 'new' ? 'todo' : status.category === 'done' ? 'done' : 'inprogress';
          return { ...entry, column, statusName: (status && status.name) || null };
        })
      );
      return withStatus;
    })
  );

  const all = cards.flat();
  const columns = {
    todo: all.filter((c) => c.column === 'todo'),
    inprogress: all.filter((c) => c.column === 'inprogress'),
    done: all.filter((c) => c.column === 'done'),
  };
  const activeIncidents = incidents.filter((i) => i.state && i.state !== 'recovered');
  const awaitingApprovals = all
    // Recovery-only tasks from a previous episode must not resurface while the screen is down again.
    .filter((c) => c.column === 'approval' && !(c.templateKey === 'advertiser-all-clear' && c.incidentState !== 'recovered'))
    .map((c) => ({
      parentKey: c.parentKey,
      title: c.title,
      role: c.role || null,
      assigneeDisplayName: c.assigneeDisplayName || null,
      proposalId: c.proposalId || null,
      templateKey: c.templateKey || null,
    }));
  return {
    columns: {
      todo: columns.todo,
      inprogress: columns.inprogress,
      done: columns.done,
    },
    awaitingApprovals,
    summary: {
      activeIncidents: activeIncidents.map((i) => ({
        key: i.key,
        assetId: i.assetId || null,
        summary: i.summary || null,
        severity: i.severity || null,
        assigneeDisplayName: i.assigneeDisplayName || null,
        teamRef: i.teamRef || null,
        verificationReopens: Number(i.verificationReopens) || 0,
      })),
      counts: {
        todo: columns.todo.length,
        inprogress: columns.inprogress.length,
        done: columns.done.length,
      },
    },
  };
}
