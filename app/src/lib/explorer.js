import * as repo from './repo';
import { enrichWithGraph } from './teamworkGraph';
import { deriveServiceHealth, latestObservation } from './nodeHealth.mjs';
import { deriveDemoScope } from './demoScope.mjs';
import { deriveBriefing } from './briefing.mjs';
import { assessServices, summarizeImpact } from './impactAssessment.mjs';
import { findIssueByLabel } from './jiraIssues';

// Node palette by kind. Status (observed/configured/inferred/unknown) is conveyed
// in the node label + data.meta, not by recolouring facts as causality.
const COLORS = {
  service: { border: '#C9372C', background: '#FFECEA' },
  impacted: { border: '#F5CD47', background: '#FFFAE6' },
  owner: { border: '#DFE1E6', background: '#F7F8F9' },
  incident: { border: '#85B8FF', background: '#E9F2FF' },
  runbook: { border: '#7EE2B8', background: '#E6FCF3' },
  team: { border: '#B8ACF6', background: '#F3F0FF' },
  working: { border: '#216E4E', background: '#E6FCF3' },
  nosignal: { border: '#B3BAC5', background: '#F7F8F9' },
};

// Edge semantics: observed signal/flow vs configured mapping vs inferred impact.
export const EDGE_STYLES = {
  observed: { color: '#1868DB', dashed: false, basisLabel: 'observed' },
  configured: { color: '#6554C0', dashed: false, basisLabel: 'configured' },
  inferred: { color: '#B65C02', dashed: true, basisLabel: 'inferred' },
};

function graphNode({
  id,
  label,
  x,
  y,
  kind,
  status,
  health,
  lifecycle,
  freshness,
  observedStatus,
  observationSummary,
  provenance,
  basis,
  teamRef,
  runbookPageId,
  criticality,
  demo,
  lastVerifiedAt,
}) {
  const c = COLORS[kind] || COLORS.owner;
  const stateLabel = lifecycle || health || status;
  return {
    id,
    position: { x, y },
    data: {
      label: `${label}\n${stateLabel} · ${provenance}`,
      meta: {
        kind,
        status,
        health: health || 'unknown',
        lifecycle: lifecycle || null,
        freshness: freshness || lastVerifiedAt || null,
        observedStatus: observedStatus ?? null,
        observationSummary: observationSummary || null,
        teamRef: teamRef || null,
        runbookPageId: runbookPageId || null,
        criticality: criticality || null,
        demo: Boolean(demo),
        provenance,
        basis,
        lastVerifiedAt: lastVerifiedAt || null,
      },
    },
    style: {
      padding: 12,
      borderRadius: 8,
      border: `1.5px solid ${c.border}`,
      background: c.background,
      fontSize: 13,
      lineHeight: 1.45,
      fontWeight: 600,
      width: 240,
      whiteSpace: 'pre-wrap',
      color: '#172B4D',
    },
  };
}

function graphEdge({ id, source, target, edgeType, label, provenance, basis, lastVerifiedAt }) {
  const style = EDGE_STYLES[edgeType] || EDGE_STYLES.inferred;
  return {
    id,
    source,
    target,
    type: 'smoothstep',
    animated: edgeType === 'observed',
    label,
    data: { edgeType, provenance, basis, lastVerifiedAt: lastVerifiedAt || null },
    labelStyle: { fill: style.color, fontSize: 11, fontWeight: 600 },
    labelBgStyle: { fill: '#FFFFFF', fillOpacity: 0.85 },
    markerEnd: { type: 'arrowclosed', color: style.color, width: 22, height: 22 },
    style: {
      stroke: style.color,
      strokeWidth: 2,
      strokeDasharray: style.dashed ? '6 4' : undefined,
    },
  };
}

// Node status vocabulary shared with the UI list/legend.
export const NODE_STATUS = ['observed', 'configured', 'inferred', 'unknown'];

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

  const observedAt = incident.lastSeen || null;
  const verifiedAt = (asset && asset.verifiedAt) || null;
  const hasOwner = Boolean(incident.ownerAccountId || incident.assigneeAccountId);
  const ownerLabel = incident.assigneeDisplayName || incident.ownerAccountId || incident.assigneeAccountId;
  const hasRunbook = Boolean(asset && asset.runbookPageId);
  const impacted = Array.isArray(asset && asset.impactedServices) ? asset.impactedServices : [];
  const impactedIds = impacted
    .map((svc) => (typeof svc === 'string' ? svc : svc && svc.externalId))
    .filter(Boolean);
  const impactedAssets = await Promise.all(
    impactedIds.map(async (externalId) => {
      try {
        return await repo.getAsset(externalId);
      } catch {
        return null;
      }
    })
  );

  const demoScope = deriveDemoScope(
    (evidence || [])
      .filter((item) => item && item.data)
      .map((item) => ({ data: item.data, observedAt: item.observedAt || item.fetchedAt || null }))
  );
  const observation = latestObservation(evidence);
  const derived = deriveServiceHealth(observation, Date.now());
  const observations = (evidence || [])
    .filter((item) => item && item.data)
    .map((item) => ({
      id: item.id,
      kind: item.kind,
      summary: item.summary,
      provenance: item.provenance,
      observedAt: item.observedAt || null,
      fetchedAt: item.fetchedAt || null,
      data: item.data,
    }))
    .sort((a, b) =>
      String(b.observedAt || b.fetchedAt || '').localeCompare(String(a.observedAt || a.fetchedAt || ''))
    )
    .slice(0, 20);

  const nodes = [
    graphNode({
      id: 'incident',
      label: `Incident: ${issueKey}`,
      x: 0,
      y: 150,
      kind: 'incident',
      status: 'observed',
      lifecycle: incident.state,
      freshness: observedAt,
      provenance: 'Jira issue',
      basis: 'SignalGraph incident record',
      lastVerifiedAt: observedAt,
    }),
    graphNode({
      id: 'service',
      label: `Service (affected): ${incident.assetId}`,
      x: 340,
      y: 150,
      kind: 'service',
      status: 'observed',
      health: derived.health,
      freshness: derived.freshness,
      observedStatus: derived.observedStatus,
      observationSummary: derived.observationSummary,
      teamRef: asset && asset.teamRef,
      runbookPageId: asset && asset.runbookPageId,
      criticality: asset && asset.criticality,
      demo: Boolean(asset && asset.demo),
      provenance: 'SignalGraph intake event',
      basis: 'signed event assetId',
      lastVerifiedAt: observedAt,
    }),
    graphNode({
      id: 'owner',
      label: hasOwner ? `Owner: ${ownerLabel}` : 'Owner: unmapped (triage)',
      x: 700,
      y: 20,
      kind: 'owner',
      status: hasOwner ? 'configured' : 'unknown',
      health: 'unknown',
      freshness: hasOwner ? verifiedAt : null,
      provenance: hasOwner
        ? 'SignalGraph owner mapping'
        : incident.triage
          ? 'no owner mapping'
          : 'asset mapped; owner not configured',
      basis: hasOwner
        ? 'configured ownerAccountId'
        : incident.triage
          ? 'unmapped — routed to triage'
          : 'no configured ownerAccountId',
      lastVerifiedAt: hasOwner ? verifiedAt : null,
    }),
  ];

  const edges = [
    graphEdge({
      id: 'e-svc-inc',
      source: 'service',
      target: 'incident',
      edgeType: 'observed',
      label: 'observed signal',
      provenance: 'SignalGraph intake → Jira',
      basis: 'signed event on this asset created/updated the incident',
      lastVerifiedAt: observedAt,
    }),
    graphEdge({
      id: 'e-svc-owner',
      source: 'service',
      target: 'owner',
      edgeType: 'configured',
      label: hasOwner ? 'configured owner' : 'no owner',
      provenance: 'SignalGraph mapping',
      basis: hasOwner
        ? 'admin-configured owner for this asset'
        : incident.triage
          ? 'no configured owner (triage)'
          : 'asset mapped to a project; no owner configured',
      lastVerifiedAt: hasOwner ? verifiedAt : null,
    }),
  ];

  // Runbook: configured evidence only. If unset we show an explicit "not configured"
  // node with no edge rather than implying a relationship that does not exist.
  nodes.push(
    graphNode({
      id: 'runbook',
      label: hasRunbook ? `Runbook: page ${asset.runbookPageId}` : 'Runbook: not configured',
      x: 0,
      y: 420,
      kind: 'runbook',
      status: hasRunbook ? 'configured' : 'unknown',
      health: 'unknown',
      freshness: hasRunbook ? verifiedAt : null,
      provenance: hasRunbook ? 'Confluence (configured)' : 'no runbook mapping',
      basis: hasRunbook ? 'configured runbookPageId' : 'no runbookPageId configured',
      lastVerifiedAt: hasRunbook ? verifiedAt : null,
    })
  );
  if (hasRunbook) {
    edges.push(
      graphEdge({
        id: 'e-inc-runbook',
        source: 'incident',
        target: 'runbook',
        edgeType: 'configured',
        label: 'configured runbook',
        provenance: 'SignalGraph → Confluence',
        basis: 'runbookPageId mapping',
        lastVerifiedAt: verifiedAt,
      })
    );
  }

  // Downstream impact is assessed per service from that service's OWN fresh
  // signal (its own incident), never assumed from the configured chain:
  // affected = own open signal, working = own recovery signal, otherwise
  // unknown (a configured dependency with no signal — not affected).
  // Layout is a 3-column snake so a long chain fits at a readable zoom.
  const allIncidents = await repo.listIncidents().catch(() => []);
  const assessments = assessServices({
    incident,
    impactedAssets: impactedIds.map((externalId, i) => ({ externalId, ...(impactedAssets[i] || {}) })),
    incidents: allIncidents,
  });
  for (const a of assessments) {
    if (a.status === 'affected' && a.signal && a.signal.incidentKey) {
      const ownEvidence = await repo.listEvidence(a.signal.incidentKey).catch(() => []);
      const ownHealth = deriveServiceHealth(latestObservation(ownEvidence || []), Date.now());
      a.health = ownHealth.health !== 'unknown' ? ownHealth.health : 'degraded';
      a.observationSummary = ownHealth.observationSummary || a.signal.summary || null;
    }
  }
  const impactSummary = summarizeImpact(assessments);

  let prev = 'service';
  let prevAssessment = null;
  const IMPACT_COLUMNS = 3;
  assessments.forEach((a, i) => {
    const target = impactedAssets[i];
    const team = a.teamRef;
    const id = `impact-${i}`;
    const col = i % IMPACT_COLUMNS;
    const row = Math.floor(i / IMPACT_COLUMNS);
    const prefix = a.status === 'affected' ? 'Affected' : a.status === 'working' ? 'Working' : 'No signal';
    nodes.push(
      graphNode({
        id,
        label: `${prefix}: ${a.externalId}${team ? ` (${team})` : ''}`,
        x: 340 + col * 300,
        y: 420 + row * 190,
        kind: a.status === 'affected' ? 'service' : a.status === 'working' ? 'working' : 'nosignal',
        status: a.status === 'unknown' ? 'unknown' : 'observed',
        health: a.health || 'unknown',
        freshness: (a.signal && a.signal.at) || (target && target.verifiedAt) || verifiedAt,
        observedStatus: null,
        observationSummary: a.observationSummary || (a.signal && a.signal.summary) || null,
        teamRef: team,
        runbookPageId: a.runbookPageId,
        criticality: a.criticality,
        demo: a.demo,
        provenance: a.status === 'unknown' ? 'Configured dependency (no signal)' : 'Own incident signal',
        basis: a.basis,
        lastVerifiedAt: (a.signal && a.signal.at) || (target && target.verifiedAt) || verifiedAt,
      })
    );
    const bothSignalling = a.status === 'affected' && (!prevAssessment || prevAssessment.status === 'affected');
    edges.push(
      graphEdge({
        id: `e-impact-${i}`,
        source: prev,
        target: id,
        edgeType: bothSignalling ? 'observed' : 'configured',
        label:
          a.status === 'affected'
            ? 'also signalling'
            : a.status === 'working'
              ? 'working — own signal'
              : 'dependency only',
        provenance: a.status === 'unknown' ? 'SignalGraph configured mapping' : 'Own incident signal',
        basis: a.basis,
        lastVerifiedAt: (a.signal && a.signal.at) || (target && target.verifiedAt) || verifiedAt,
      })
    );
    prev = id;
    prevAssessment = a;
  });

  // Ads scheduled on the affected service (e.g. a dark screen): each booked ad
  // is an affected item with its own node, sourced from the monitor evidence
  // for TODAY's schedule on THIS service only.
  const adSchedule = (demoScope && demoScope.adSchedule) || [];
  if (adSchedule.length) {
    const adBaseY = impacted.length ? 420 + Math.ceil(impacted.length / 3) * 190 : 420;
    const allConfirmed =
      demoScope.playsConfirmedToday != null &&
      demoScope.expectedPlaysToday != null &&
      demoScope.playsConfirmedToday >= demoScope.expectedPlaysToday;
    adSchedule.forEach((ad, i) => {
      const id = `ad-${i}`;
      const col = i % 3;
      const row = Math.floor(i / 3);
      nodes.push(
        graphNode({
          id,
          label: `${allConfirmed ? 'Ad playing' : 'Ad not playing'}: ${ad.campaign || 'Campaign'}${ad.client ? ` (${ad.client})` : ''}`,
          x: 340 + col * 300,
          y: adBaseY + row * 190,
          kind: allConfirmed ? 'working' : 'impacted',
          status: 'observed',
          health: allConfirmed ? 'healthy' : 'down',
          freshness: demoScope.observedAt || observedAt,
          observationSummary: `${ad.playsBookedToday ?? '?'} plays booked today, ${demoScope.playsConfirmedToday ?? 0} confirmed`,
          demo: demoScope.demo,
          provenance: 'Monitor schedule + proof-of-play',
          basis: `Booked for today on this screen; proof-of-play confirmed ${demoScope.playsConfirmedToday ?? 0} plays${ad.window ? ` (window ${ad.window})` : ''}`,
          lastVerifiedAt: demoScope.observedAt || observedAt,
        })
      );
      edges.push(
        graphEdge({
          id: `e-ad-${i}`,
          source: 'service',
          target: id,
          edgeType: 'observed',
          label: allConfirmed ? 'playing' : 'not playing',
          provenance: 'Monitor schedule + proof-of-play',
          basis: `Ad scheduled on ${incident.assetId} today; confirmed plays ${demoScope.playsConfirmedToday ?? 0}`,
          lastVerifiedAt: demoScope.observedAt || observedAt,
        })
      );
    });
  }

  const enriched = await enrichWithGraph({ nodes, edges }, userAri);
  const rawTasks = (await repo.listTasks(issueKey).catch(() => []) || []).sort((a, b) =>
    String(a.templateKey).localeCompare(String(b.templateKey))
  );
  // Surface each approval-gated task's proposal state/expiry so the UI can
  // tell "approve now" from "proposal expired — re-propose" (proposals live
  // 15 minutes; tasks otherwise stay pending-approval forever).
  const tasks = await Promise.all(
    rawTasks.map(async (task) => {
      if (!task || !task.proposalId || task.status !== 'pending-approval') return task;
      const proposal = await repo.getProposal(task.proposalId).catch(() => null);
      if (!proposal) return { ...task, proposalStatus: 'not_found' };
      return { ...task, proposalStatus: proposal.status, proposalExpiresAt: proposal.expiresAt || null };
    })
  );
  // Remediation proposals for this issue (newest first), so a pending proposal
  // survives a page refresh instead of the Approve button silently disabling.
  // Approval-gated follow-up task proposals are excluded — those ride on tasks.
  const proposals = ((await repo.listProposalsForIssue(issueKey).catch(() => [])) || [])
    .filter((p) => p && p.actionType === 'create-remediation' && !(p.payload && p.payload.taskKey))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 5)
    .map((p) => ({
      proposalId: p.proposalId,
      status: p.status,
      issueKey: p.issueKey,
      actionType: p.actionType,
      createdAt: p.createdAt || null,
      expiresAt: p.expiresAt || null,
      executedAt: p.executedAt || null,
      remediationIssueKey: p.remediationIssueKey || null,
      summary: (p.payload && p.payload.summary) || null,
    }));

  // Existing ad-hoc remediation for this incident (deterministic label), so
  // the UI can show/open it instead of offering to create a duplicate.
  const remediationLabel = `sg-remediation-${String(issueKey).toLowerCase()}`;
  const existingRemediationKey = incident.projectKey
    ? await findIssueByLabel(incident.projectKey, remediationLabel).catch(() => null)
    : null;

  return {
    issueKey,
    incident,
    remediation: existingRemediationKey ? { issueKey: existingRemediationKey, label: remediationLabel } : null,
    correlation: correlation || null,
    evidence,
    observations,
    tasks,
    proposals,
    demo: Boolean((asset && asset.demo) || (incident && incident.demo)),
    demoScope,
    briefing: deriveBriefing({ incident, correlation, tasks, demoScope, graph: enriched.graph, impactAssessments: assessments }),
    impact: { assessments, summary: impactSummary },
    graph: enriched.graph,
    graphStatus: enriched.graphStatus,
  };
}
