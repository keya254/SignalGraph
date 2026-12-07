import * as repo from './repo';
import { enrichWithGraph } from './teamworkGraph';

const COLORS = {
  service: { border: '#AE2E24', background: '#FFECEA' },
  impacted: { border: '#F5CD47', background: '#FFFAE6' },
  owner: { border: '#DFE1E6', background: '#F7F8F9' },
  incident: { border: '#85B8FF', background: '#E9F2FF' },
  runbook: { border: '#7EE2B8', background: '#E6FCF3' },
  release: { border: '#F5CD47', background: '#FFFAE6' },
  team: { border: '#B8ACF6', background: '#F3F0FF' },
};

function graphNode(id, label, x, y, provenance, kind) {
  const c = COLORS[kind] || COLORS.owner;
  return {
    id,
    position: { x, y },
    data: { label: `${label}\n(${provenance})` },
    style: {
      padding: 12,
      borderRadius: 8,
      border: `1.5px solid ${c.border}`,
      background: c.background,
      fontSize: 13,
      lineHeight: 1.45,
      fontWeight: 600,
      width: 230,
      whiteSpace: 'pre-wrap',
      color: '#172B4D',
    },
  };
}

// Clear, directional, animated edge with an arrowhead and an optional status label.
function graphEdge(id, source, target, color = '#6554C0', label) {
  return {
    id,
    source,
    target,
    type: 'smoothstep',
    animated: true,
    label,
    labelStyle: { fill: color, fontSize: 11, fontWeight: 600 },
    labelBgStyle: { fill: '#FFFFFF', fillOpacity: 0.85 },
    markerEnd: { type: 'arrowclosed', color, width: 22, height: 22 },
    style: { stroke: color, strokeWidth: 2 },
  };
}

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
    graphNode('incident', `Incident: ${issueKey}`, 0, 150, 'Jira', 'incident'),
    graphNode('runbook', hasRunbook ? `Runbook: page ${asset.runbookPageId}` : 'Runbook: not configured', 0, 350, hasRunbook ? 'Confluence (configured)' : 'unavailable', 'runbook'),
    graphNode('release', 'Recent release', 0, 520, 'unavailable (local)', 'release'),
    graphNode('service', `Service (affected): ${incident.assetId}`, 320, 150, 'SignalGraph mapping (affected)', 'service'),
    graphNode('owner', ownerLabel, 640, 20, 'SignalGraph mapping', 'owner'),
  ];

  const edges = [
    graphEdge('e-svc-inc', 'service', 'incident', '#0C66E4', 'signal'),
    graphEdge('e-svc-owner', 'service', 'owner', '#6554C0', 'owner'),
    graphEdge('e-inc-runbook', 'incident', 'runbook', '#216E4E', 'runbook'),
    graphEdge('e-inc-release', 'incident', 'release', '#974F0C', 'recent change'),
  ];

  // Impact propagation: affected service -> downstream services (illustrative local mapping).
  const impacted = Array.isArray(asset && asset.impactedServices) ? asset.impactedServices : [];
  let prev = 'service';
  impacted.forEach((svc, i) => {
    const id = `impact-${i}`;
    nodes.push(graphNode(id, `Affected: ${svc}`, 320, 350 + i * 120, 'SignalGraph mapping (impact)', 'impacted'));
    edges.push(graphEdge(`e-impact-${i}`, prev, id, '#AE2E24', 'impacts'));
    prev = id;
  });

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
