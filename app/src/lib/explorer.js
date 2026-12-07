import * as repo from './repo';
import { enrichWithGraph } from './teamworkGraph';

const NODE_COLORS = {
  service: { border: '#85B8FF', background: '#E9F2FF' },
  owner: { border: '#DFE1E6', background: '#F7F8F9' },
  incident: { border: '#85B8FF', background: '#E9F2FF' },
  runbook: { border: '#7EE2B8', background: '#E6FCF3' },
  release: { border: '#F5CD47', background: '#FFFAE6' },
  team: { border: '#B8ACF6', background: '#F3F0FF' },
};

function graphNode(id, label, x, y, provenance) {
  const palette = NODE_COLORS[id] || NODE_COLORS[String(id).split('-')[0]] || NODE_COLORS.owner;
  return {
    id,
    position: { x, y },
    data: { label: `${label}\n(${provenance})` },
    style: {
      padding: 12,
      borderRadius: 8,
      border: `1.5px solid ${palette.border}`,
      background: palette.background,
      fontSize: 13,
      lineHeight: 1.45,
      fontWeight: 600,
      width: 230,
      whiteSpace: 'pre-wrap',
      color: '#172B4D',
    },
  };
}

function graphEdge(id, source, target) {
  return { id, source, target, animated: true, style: { stroke: '#6554C0' } };
}

// Builds the Incident Explorer view model for a Jira issue.
// The base graph is a local mapping; when a Teamwork Graph query is configured and a
// user AR I is supplied, it is enriched with real graph teams (per-node provenance).
export async function getIncidentContext(issueKey, options = {}) {
  const userAri = options.userAri || null;
  if (!issueKey) {
    return { issueKey: null, incident: null, correlation: null, evidence: [], graph: { nodes: [], edges: [] }, graphStatus: 'no_issue' };
  }

  const incident = await repo.getIncident(issueKey);
  if (!incident) {
    return { issueKey, incident: null, correlation: null, evidence: [], graph: { nodes: [], edges: [] }, graphStatus: 'no_incident' };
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

  const enriched = await enrichWithGraph({ nodes, edges }, userAri);

  return {
    issueKey,
    incident,
    correlation: correlation || null,
    evidence,
    graph: enriched.graph,
    graphStatus: enriched.graphStatus,
  };
}
