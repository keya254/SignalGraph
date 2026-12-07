import Resolver from '@forge/resolver';
import { getIncidentContext } from '../lib/explorer';
import { approveProposal, createProposal } from '../lib/approvals';
import { getProposal } from '../lib/repo';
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

export const handler = resolver.getDefinitions();
