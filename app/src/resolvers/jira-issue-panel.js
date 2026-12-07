import Resolver from '@forge/resolver';
import { getIncidentContext } from '../lib/explorer';
import { approveProposal, createProposal } from '../lib/approvals';

const resolver = new Resolver();

function issueKeyFrom(req) {
  return (
    (req && req.context && req.context.extension && req.context.extension.issue && req.context.extension.issue.key) ||
    (req && req.payload && req.payload.issueKey) ||
    null
  );
}

// Custom UI issue panel: context provides the current issue key and user.
resolver.define('getIncidentContext', async (req) => {
  const accountId = req && req.context && req.context.accountId;
  const userAri = accountId ? `ari:cloud:identity::user/${accountId}` : null;
  return getIncidentContext(issueKeyFrom(req), { userAri });
});

// Create an immutable remediation proposal (does not execute anything).
resolver.define('createProposal', async (req) => {
  const issueKey = issueKeyFrom(req);
  const actionType = (req && req.payload && req.payload.actionType) || 'create-remediation';
  const payload =
    (req && req.payload && req.payload.proposalPayload) || { summary: `Remediation for ${issueKey}` };
  return createProposal({ issueKey, actionType, payload });
});

// Approve + execute once (re-check hash/state, atomic consume).
resolver.define('approveProposal', async (req) => {
  const proposalId = req && req.payload && req.payload.proposalId;
  const actorAccountId = (req && req.context && req.context.accountId) || null;
  return approveProposal(proposalId, { actorAccountId });
});

export const handler = resolver.getDefinitions();
