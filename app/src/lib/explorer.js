import * as repo from './repo';

function graphNode(id, label, x, y, provenance) {
  return {
    id,
    position: { x, y },
    data: { label: `${label}\n(${provenance})` },
    style: {
      padding: 10,
      borderRadius: 8,
      border: '1px solid #DCDFE4',
      background: '#FFFFFF',
      fontSize: 12,
      width: 180,
      whiteSpace: 'pre-wrap',
      color: '#172B4D',
    },
  };
}

function graphEdge(id, source, target) {
  return { id, source, target, animated: true, style: { stroke: '#6554C0' } };
}

// Builds the Incident Explorer view model for a Jira issue.
// For now the graph is a clearly-labelled local mapping (Teamwork Graph replaced in G12).
export async function getIncidentContext(issueKey) {
  if (!issueKey) {
    return { issueKey: null, incident: null, correlation: null, evidence: [], graph: { nodes: [], edges: [] } };
  }

  const incident = await repo.getIncident(issueKey);
  if (!incident) {
    return { issueKey, incident: null, correlation: null, evidence: [], graph: { nodes: [], edges: [] } };
  }

  const correlation = incident.fingerprint ? await repo.getCorrelation(incident.fingerprint) : null;
  const asset = incident.assetId ? await repo.getAsset(incident.assetId) : null;

  let evidence = [];
  try {
    evidence = (await repo.listEvidence(issueKey)) || [];
  } catch {
    evidence = [];
  }

  const ownerLabel = incident.ownerAccountId ? `Owner: ${incident.ownerAccountId}` : 'Owner: unmapped (triage)';
  const hasRunbook = Boolean(asset && asset.runbookPageId);

  const nodes = [
    graphNode('service', `Service: ${incident.assetId}`, 0, 120, 'SignalGraph mapping'),
    graphNode('owner', ownerLabel, 0, 0, 'SignalGraph mapping'),
    graphNode('incident', `Incident: ${issueKey}`, 230, 60, 'Jira'),
    graphNode('runbook', hasRunbook ? `Runbook: page ${asset.runbookPageId}` : 'Runbook: not configured', 460, 0, hasRunbook ? 'Confluence (configured)' : 'unavailable'),
    graphNode('release', 'Recent release', 460, 150, 'unavailable (local)'),
  ];

  const edges = [
    graphEdge('e1', 'service', 'owner'),
    graphEdge('e2', 'service', 'incident'),
    graphEdge('e3', 'incident', 'runbook'),
    graphEdge('e4', 'incident', 'release'),
  ];

  return { issueKey, incident, correlation: correlation || null, evidence, graph: { nodes, edges } };
}
