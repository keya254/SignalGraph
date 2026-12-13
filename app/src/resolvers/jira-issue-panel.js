import Resolver from '@forge/resolver';
import { getIncidentContext } from '../lib/explorer';
import { approveProposal, createProposal, createTaskProposal } from '../lib/approvals';
import { getProposal } from '../lib/repo';
import * as repo from '../lib/repo';
import api, { route } from '@forge/api';
import { getBoard } from '../lib/board';
import { getOverview } from '../lib/overview';
import { decideVerification } from '../lib/verification.mjs';
import { currentUserCanViewIssue } from '../lib/authz';

const resolver = new Resolver();

function issueKeyFrom(req) {
  return (
    (req && req.context && req.context.extension && req.context.extension.issue && req.context.extension.issue.key) ||
    (req && req.payload && req.payload.issueKey) ||
    null
  );
}

// Custom UI issue panel and full-page workspace: context provides the issue key
// in the panel, while the workspace passes it explicitly from its route.
resolver.define('getIncidentContext', async (req) => {
  const issueKey = issueKeyFrom(req);
  if (!issueKey) {
    return { issueKey: null, incident: null, correlation: null, evidence: [], graph: { nodes: [], edges: [] }, graphStatus: 'no_issue' };
  }
  if (!(await currentUserCanViewIssue(issueKey))) {
    return { issueKey, forbidden: true, incident: null, correlation: null, evidence: [], graph: { nodes: [], edges: [] }, graphStatus: 'forbidden' };
  }
  const accountId = req && req.context && req.context.accountId;
  const userAri = accountId ? `ari:cloud:identity::user/${accountId}` : null;
  return getIncidentContext(issueKey, { userAri });
});

// Create an immutable remediation proposal (does not execute anything).
resolver.define('createProposal', async (req) => {
  const issueKey = issueKeyFrom(req);
  if (!issueKey || !(await currentUserCanViewIssue(issueKey))) throw new Error('forbidden');
  const actionType = (req && req.payload && req.payload.actionType) || 'create-remediation';
  const payload =
    (req && req.payload && req.payload.proposalPayload) || { summary: `Remediation for ${issueKey}` };
  return createProposal({ issueKey, actionType, payload });
});

// Approve + execute once (re-check hash/state, atomic consume).
resolver.define('approveProposal', async (req) => {
  const proposalId = req && req.payload && req.payload.proposalId;
  const proposal = await getProposal(proposalId);
  if (!proposal || !(await currentUserCanViewIssue(proposal.issueKey))) throw new Error('forbidden');
  const actorAccountId = (req && req.context && req.context.accountId) || null;
  return approveProposal(proposalId, { actorAccountId });
});

// Re-propose an approval-gated task whose proposal expired (dedupes against
// any already-created linked issue before minting a fresh proposal).
resolver.define('createTaskProposal', async (req) => {
  const issueKey = issueKeyFrom(req);
  const taskKey = req && req.payload && req.payload.taskKey;
  if (!issueKey || !taskKey || !(await currentUserCanViewIssue(issueKey))) throw new Error('forbidden');
  return createTaskProposal(issueKey, taskKey);
});


// Pre-digested overview for the project-page landing view (no issue selected):
// what happened, what's affected, what's been done and the remedy per active
// incident, plus fleet/business-impact/report aggregates. Visibility is
// applied inside getOverview so aggregates never include hidden issues.
resolver.define('getOverview', async () =>
  getOverview({ canView: (key) => currentUserCanViewIssue(key) })
);

// Simple board for the project-page landing view (no issue selected).
resolver.define('getBoard', async (req) => {
  return getBoard();
});

// Drag a board card between columns: transitions the Jira issue as the
// signed-in user. Moving an INCIDENT to Done is gated by monitoring
// verification — without a recovery signal the move is refused with guidance.
resolver.define('transitionIssueCard', async (req) => {
  const payload = (req && req.payload) || {};
  const issueKey = payload.issueKey;
  const kind = payload.kind || 'incident';
  const targetCategory = payload.targetCategory;
  if (!issueKey || !['todo', 'inprogress', 'done'].includes(targetCategory)) {
    return { ok: false, error: 'invalid_request' };
  }
  if (!(await currentUserCanViewIssue(issueKey))) return { ok: false, error: 'forbidden' };

  if (kind === 'incident' && targetCategory === 'done') {
    const incident = await repo.getIncident(issueKey);
    if (incident) {
      const correlation = incident.fingerprint ? await repo.getCorrelation(incident.fingerprint) : null;
      const decision = decideVerification({ incident, correlation });
      if (decision.action === 'reopen') {
        return { ok: false, refused: true, reason: decision.reason, detail: decision.detail, reopenNumber: decision.reopenNumber };
      }
    }
  }

  const listRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
  if (!listRes.ok) return { ok: false, error: `transitions_unavailable:${listRes.status}` };
  const listJson = await listRes.json().catch(() => ({}));
  const transitions = listJson.transitions || [];
  const preferred = { todo: ['to do'], inprogress: ['in progress'], done: ['done', 'closed', 'resolved'] }[targetCategory] || [];
  const target =
    transitions.find((tr) => tr.to && preferred.includes(String(tr.to.name || '').toLowerCase())) ||
    transitions.find((tr) => tr.to && tr.to.statusCategory && tr.to.statusCategory.key === (targetCategory === 'inprogress' ? 'indeterminate' : targetCategory));
  if (!target) return { ok: false, error: 'no_transition_to_column' };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transition: { id: target.id } }),
  });
  return { ok: res.ok, statusCode: res.status, statusName: target.to && target.to.name };
});

export const handler = resolver.getDefinitions();
