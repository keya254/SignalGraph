import React, { useEffect, useMemo, useState } from 'react';
import ReactFlow, { Background, Controls, MiniMap, ReactFlowProvider, useReactFlow } from 'reactflow';
import { invoke, router, view } from '@forge/bridge';

const palette = {
  canvas: '#FFFFFF',
  sunken: '#F7F8F9',
  text: '#172B4D',
  subtle: '#44546F',
  border: '#DCDFE4',
  brand: '#0C66E4',
  danger: '#AE2E24',
  warning: '#974F0C',
  success: '#216E4E',
  accent: '#6554C0',
  disabled: '#6B778C',
};

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

const HEALTH_COLORS = {
  healthy: palette.success,
  degraded: palette.warning,
  down: palette.danger,
  stale: palette.disabled,
  impacted: palette.warning,
  unknown: palette.disabled,
  'n/a': palette.subtle,
};

const PROVENANCE_COLORS = {
  observed: palette.brand,
  configured: palette.accent,
  inferred: palette.warning,
  unknown: palette.disabled,
};

const chip = (text, color) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '2px 8px',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  color,
  background: `${color}14`,
  border: `1px solid ${color}44`,
  whiteSpace: 'nowrap',
});

const button = (primary) => ({
  padding: '6px 12px',
  borderRadius: 6,
  border: `1px solid ${primary ? palette.brand : palette.border}`,
  background: primary ? palette.brand : palette.canvas,
  color: primary ? '#FFFFFF' : palette.text,
  fontWeight: 600,
  cursor: 'pointer',
});

function extractIssueKey(context, history) {
  const candidates = [
    history && history.location && history.location.pathname,
    context && context.location,
    typeof window !== 'undefined' ? window.location.pathname : null,
    typeof window !== 'undefined' ? window.location.search : null,
  ];
  for (const value of candidates) {
    if (!value) continue;
    const text = String(value);
    const queryMatch = /[?&]issueKey=([A-Za-z][A-Za-z0-9_]*-\d+)/.exec(text);
    if (queryMatch) return queryMatch[1].toUpperCase();
    const segments = text.split(/[/?#&=]+/).filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      if (ISSUE_KEY_RE.test(segments[i])) return segments[i].toUpperCase();
    }
  }
  return null;
}

const Section = ({ title, children, compact }) => (
  <section style={{ marginTop: compact ? 12 : 18 }}>
    <h3
      style={{
        fontSize: 13,
        color: palette.subtle,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        margin: '0 0 8px',
      }}
    >
      {title}
    </h3>
    {children}
  </section>
);

const boundedJson = (value) => {
  try {
    const text = JSON.stringify(value);
    if (!text) return '—';
    return text.length > 1200 ? `${text.slice(0, 1200)}…` : text;
  } catch {
    return '—';
  }
};

function GraphCanvas({ nodes, edges, height, onNodeClick, showFit = true }) {
  return (
    <div style={{ position: 'relative', height, width: '100%', minHeight: 0, border: `1px solid ${palette.border}`, borderRadius: 8, background: palette.canvas, overflow: 'hidden' }}>
      <ReactFlowProvider>
        <GraphInner nodes={nodes} edges={edges} onNodeClick={onNodeClick} showFit={showFit} />
      </ReactFlowProvider>
    </div>
  );
}

function GraphInner({ nodes, edges, onNodeClick, showFit }) {
  const flow = useReactFlow();
  return (
    <>
      {showFit ? (
        <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 5 }}>
          <button style={button(false)} onClick={() => flow.fitView({ padding: 0.2 })}>
            Fit to view
          </button>
        </div>
      ) : null}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={{ padding: 0.2, minZoom: 0.2, maxZoom: 1.2 }}
        minZoom={0.2}
        maxZoom={1.6}
        nodesDraggable
        nodesConnectable={false}
        onNodeClick={(event, node) => onNodeClick && onNodeClick(node)}
      >
        <Background />
        <Controls />
        <MiniMap pannable zoomable />
      </ReactFlow>
    </>
  );
}

function Legend() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <span style={chip('Observed', palette.brand)}>Observed signal</span>
      <span style={chip('Configured', palette.accent)}>Configured mapping</span>
      <span style={chip('Inferred', palette.warning)}>Inferred (not observed)</span>
      <span style={chip('Unknown', palette.disabled)}>Unknown / no telemetry</span>
    </div>
  );
}

function NodeTable({ nodes, edges, onSelect }) {
  const labelById = Object.fromEntries((nodes || []).map((n) => [n.id, String(n.data.label).replace(/\n/g, ' ')]));
  return (
    <div style={{ border: `1px solid ${palette.border}`, borderRadius: 8, padding: 12, overflow: 'auto' }}>
      <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>Nodes</h4>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: 'left', color: palette.subtle }}>
            <th style={{ padding: '4px 8px' }}>Node</th>
            <th style={{ padding: '4px 8px' }}>Health</th>
            <th style={{ padding: '4px 8px' }}>Provenance class</th>
            <th style={{ padding: '4px 8px' }}>Basis</th>
            <th style={{ padding: '4px 8px' }}>Freshness</th>
          </tr>
        </thead>
        <tbody>
          {(nodes || []).map((n) => {
            const meta = n.data.meta || {};
            return (
              <tr
                key={n.id}
                tabIndex={0}
                onClick={() => onSelect && onSelect(n)}
                onKeyDown={(e) => e.key === 'Enter' && onSelect && onSelect(n)}
                style={{ borderTop: `1px solid ${palette.border}`, cursor: 'pointer' }}
              >
                <td style={{ padding: '6px 8px' }}><strong>{labelById[n.id] || n.id}</strong></td>
                <td style={{ padding: '6px 8px' }}>{meta.lifecycle ? `lifecycle: ${meta.lifecycle}` : meta.health || 'unknown'}</td>
                <td style={{ padding: '6px 8px' }}>{meta.status || 'unknown'}</td>
                <td style={{ padding: '6px 8px' }}>{meta.basis || '—'}</td>
                <td style={{ padding: '6px 8px' }}>{meta.freshness || meta.lastVerifiedAt || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h4 style={{ margin: '14px 0 6px', fontSize: 13 }}>Relationships</h4>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: 'left', color: palette.subtle }}>
            <th style={{ padding: '4px 8px' }}>From → To</th>
            <th style={{ padding: '4px 8px' }}>Type</th>
            <th style={{ padding: '4px 8px' }}>Basis</th>
            <th style={{ padding: '4px 8px' }}>Provenance</th>
            <th style={{ padding: '4px 8px' }}>Freshness</th>
          </tr>
        </thead>
        <tbody>
          {(edges || []).map((e) => {
            const meta = e.data || {};
            return (
              <tr key={e.id} style={{ borderTop: `1px solid ${palette.border}` }}>
                <td style={{ padding: '6px 8px' }}>
                  <strong>{labelById[e.source] || e.source}</strong>
                  {'  →  '}
                  <strong>{labelById[e.target] || e.target}</strong>
                </td>
                <td style={{ padding: '6px 8px' }}>{meta.edgeType || 'inferred'}</td>
                <td style={{ padding: '6px 8px' }}>{meta.basis || '—'}</td>
                <td style={{ padding: '6px 8px' }}>{meta.provenance || '—'}</td>
                <td style={{ padding: '6px 8px' }}>{meta.lastVerifiedAt || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EvidenceList({ evidence, observations }) {
  const items = (evidence && evidence.length ? evidence : observations) || [];
  if (!items.length) return <div style={{ fontSize: 13, color: palette.subtle }}>No evidence attached yet.</div>;
  return (
    <ul style={{ margin: 0, paddingLeft: 18 }}>
      {items.slice(0, 12).map((item) => (
        <li key={item.id} style={{ fontSize: 13, color: palette.text, marginBottom: 6 }}>
          <strong>{item.kind}</strong> — {item.summary}{' '}
          <span style={{ color: palette.subtle }}>({item.provenance || 'unknown'})</span>
          {item.observedAt || item.fetchedAt ? (
            <div style={{ color: palette.subtle, fontSize: 12 }}>{item.observedAt || item.fetchedAt}</div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function DemoScope({ scope }) {
  if (!scope) return null;
  const fmt = (value) => (value == null ? '—' : Number(value).toLocaleString());
  const money =
    scope.billingExposure == null
      ? null
      : `${scope.currency || ''} ${Number(scope.billingExposure).toLocaleString()}`.trim();
  const facts = [
    scope.affectedMeters != null ? `Meters: ${fmt(scope.affectedMeters)}` : null,
    scope.affectedBuildings != null ? `Buildings: ${fmt(scope.affectedBuildings)}` : null,
    scope.affectedAccounts != null ? `Accounts: ${fmt(scope.affectedAccounts)}` : null,
    money ? `Billing exposure: ${money}` : null,
    scope.readingsAgeMinutes != null ? `Readings age: ${fmt(scope.readingsAgeMinutes)}m` : null,
    scope.staleMinutes != null ? `Stale: ${fmt(scope.staleMinutes)}m` : null,
    scope.rejectedPercent != null ? `Rejected readings: ${fmt(scope.rejectedPercent)}%` : null,
    scope.rejectedAccounts != null ? `Rejected accounts: ${fmt(scope.rejectedAccounts)}` : null,
    scope.delayedInvoices != null ? `Delayed invoices: ${fmt(scope.delayedInvoices)}` : null,
    scope.declinedPayments != null ? `Declined payments: ${fmt(scope.declinedPayments)}` : null,
    scope.settlementDelayMinutes != null ? `Settlement delay: ${fmt(scope.settlementDelayMinutes)}m` : null,
  ].filter(Boolean);

  return (
    <div style={{ border: `1px dashed ${palette.warning}`, background: '#FFFAE6', borderRadius: 8, padding: 12, marginTop: 8 }}>
      <div style={{ fontWeight: 700, color: palette.warning, fontSize: 13 }}>
        Demo data — {scope.scenarioLabel || scope.scenario || 'synthetic water-utility scenario'}
      </div>
      {scope.note ? <div style={{ fontSize: 12, color: palette.subtle, marginTop: 4 }}>{scope.note}</div> : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {facts.map((fact) => (
          <span key={fact} style={chip(fact, palette.warning)}>{fact}</span>
        ))}
      </div>
      {scope.observedAt ? (
        <div style={{ fontSize: 11, color: palette.subtle, marginTop: 6 }}>Observed {scope.observedAt}</div>
      ) : null}
    </div>
  );
}

function IncidentSummary({ data }) {
  const { incident, correlation } = data;
  if (!incident) return null;
  return (
    <div style={{ fontSize: 13, color: palette.text, lineHeight: 1.6 }}>
      <div><strong>{incident.assetId}</strong> · owner: {incident.ownerAccountId || 'unmapped'}</div>
      <div>State: {incident.state}{incident.triage ? ' · triage' : ''}</div>
      <div>Severity: {incident.severity || 'unspecified'}</div>
      <div>Observations: {incident.occurrenceCount ?? 0}</div>
      {incident.teamRef ? <div>Team: {incident.teamRef}</div> : null}
      {incident.assigneeDisplayName || incident.assigneeAccountId || incident.ownerAccountId ? (
        <div>Assigned to: {incident.assigneeDisplayName || incident.assigneeAccountId || incident.ownerAccountId}</div>
      ) : (
        <div>Assigned to: unassigned</div>
      )}
      {incident.assigneeGroup ? <div>Assignee group: {incident.assigneeGroup}</div> : null}
      {incident.skills && incident.skills.length ? <div>Skills: {incident.skills.join(', ')}</div> : null}
      {incident.watchers && incident.watchers.length ? <div>Watchers: {incident.watchers.map((w) => w.displayName || w.accountId).join(', ')}</div> : null}
      {incident.assignmentRationale ? <div>Assignment: {incident.assignmentRationale}</div> : null}
      {incident.ruleId ? <div>Routing rule: {incident.ruleId}</div> : null}
      {incident.slaDueAt ? <div>SLA due: {incident.slaDueAt}{incident.slaMinutes != null ? ` (${incident.slaMinutes}m)` : ''}</div> : null}
      <div>First seen: {(correlation && correlation.firstSeen) || incident.firstSeen || '—'}</div>
      <div>Last seen: {incident.lastSeen || '—'}</div>
    </div>
  );
}

function Approvals({ issueKey, proposal, setProposal, actionMsg, setActionMsg }) {
  const propose = async () => {
    try {
      const p = await invoke('createProposal', {
        issueKey,
        proposalPayload: { summary: `Remediation for ${issueKey}` },
      });
      setProposal(p);
      setActionMsg(`Proposal ${p.proposalId} created (pending approval).`);
    } catch (e) {
      setActionMsg(`Error: ${e}`);
    }
  };

  const approve = async () => {
    if (!proposal) return;
    try {
      const r = await invoke('approveProposal', { proposalId: proposal.proposalId });
      if (r.ok) {
        setActionMsg(`Created linked remediation ${r.remediationIssueKey}${r.alreadyExecuted ? ' (already executed)' : ''}.`);
        setProposal({ ...proposal, status: 'executed' });
      } else {
        setActionMsg(`Approve failed: ${r.error}`);
      }
    } catch (e) {
      setActionMsg(`Error: ${e}`);
    }
  };

  return (
    <div>
      {proposal ? (
        <div style={{ fontSize: 13 }}>
          Proposal <code>{proposal.proposalId}</code> — status {proposal.status}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: palette.subtle }}>No pending proposals.</div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button style={button(false)} onClick={propose}>Propose remediation</button>
        <button style={button(true)} onClick={approve} disabled={!proposal}>
          Approve &amp; create linked remediation
        </button>
      </div>
      {actionMsg ? <div style={{ fontSize: 12, color: palette.subtle, marginTop: 6 }}>{actionMsg}</div> : null}
    </div>
  );
}

function DetailsDrawer({ node, observations, onClose }) {
  if (!node) return null;
  const meta = node.data.meta || {};
  const healthColor = HEALTH_COLORS[meta.health] || palette.disabled;
  const provColor = PROVENANCE_COLORS[meta.status] || palette.disabled;
  return (
    <aside
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        width: 420,
        maxWidth: '92vw',
        height: '100vh',
        background: palette.canvas,
        borderLeft: `1px solid ${palette.border}`,
        boxShadow: '-8px 0 24px rgba(9,30,66,0.12)',
        overflow: 'auto',
        padding: 16,
        zIndex: 30,
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{String(node.data.label).split('\n')[0]}</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
            {meta.lifecycle ? (
              <span style={chip(`lifecycle: ${meta.lifecycle}`, palette.brand)}>{meta.lifecycle}</span>
            ) : (
              <span style={chip(meta.health || 'unknown', healthColor)}>{meta.health || 'unknown'}</span>
            )}
            <span style={chip(meta.status || 'unknown', provColor)}>{meta.status || 'unknown'}</span>
          </div>
        </div>
        <button style={button(false)} onClick={onClose}>Close</button>
      </div>

      <Section title="Provenance and freshness" compact>
        <dl style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
          <dt style={{ color: palette.subtle }}>Provenance</dt><dd style={{ margin: '0 0 6px' }}>{meta.provenance || '—'}</dd>
          <dt style={{ color: palette.subtle }}>Basis</dt><dd style={{ margin: '0 0 6px' }}>{meta.basis || '—'}</dd>
          <dt style={{ color: palette.subtle }}>Freshness</dt><dd style={{ margin: '0 0 6px' }}>{meta.freshness || meta.lastVerifiedAt || '—'}</dd>
          <dt style={{ color: palette.subtle }}>Observed status</dt><dd style={{ margin: '0 0 6px' }}>{meta.observedStatus ?? '—'}</dd>
          <dt style={{ color: palette.subtle }}>Observation summary</dt><dd style={{ margin: 0 }}>{meta.observationSummary || '—'}</dd>
        </dl>
      </Section>

      <Section title="Recent observations" compact>
        {observations && observations.length ? (
          observations.slice(0, 6).map((obs) => (
            <div key={obs.id} style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 8, marginTop: 8 }}>
              <div style={{ fontSize: 13 }}>
                <strong>{obs.kind}</strong> <span style={{ color: palette.subtle }}>{obs.observedAt || obs.fetchedAt || ''}</span>
              </div>
              <div style={{ fontSize: 13 }}>{obs.summary}</div>
              <pre style={{ margin: '6px 0 0', padding: 8, background: palette.sunken, borderRadius: 6, fontSize: 11, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {boundedJson(obs.data)}
              </pre>
            </div>
          ))
        ) : (
          <div style={{ fontSize: 13, color: palette.subtle }}>No typed observations recorded for this incident.</div>
        )}
      </Section>
    </aside>
  );
}

function TaskPlan({ tasks, onApprove }) {
  if (!tasks || !tasks.length) {
    return <div style={{ fontSize: 13, color: palette.subtle }}>No follow-up tasks configured for this incident.</div>;
  }
  return (
    <ul style={{ margin: 0, paddingLeft: 16 }}>
      {tasks.map((task) => {
        const color =
          task.status === 'created'
            ? palette.success
            : task.status === 'pending-approval'
              ? palette.warning
              : task.status === 'failed'
                ? palette.danger
                : palette.disabled;
        return (
          <li key={task.templateKey} style={{ marginBottom: 10 }}>
            <div>
              <strong>{task.summary}</strong>{' '}
              <span style={chip(task.status, color)}>{task.status}</span>
            </div>
            <div style={{ fontSize: 12, color: palette.subtle }}>
              {task.role ? `role: ${task.role} · ` : ''}
              {task.requiresApproval ? 'requires human approval' : 'auto task'} · template {task.templateKey}
            </div>
            <div style={{ fontSize: 12, color: palette.subtle }}>
              assignee: {task.assigneeDisplayName || task.assigneeAccountId || 'unassigned'}
              {task.assigneeGroup ? ` · group: ${task.assigneeGroup}` : ''}
              {task.skills && task.skills.length ? ` · skills: ${task.skills.join(', ')}` : ''}
            </div>
            {task.rationale ? <div style={{ fontSize: 12, color: palette.subtle }}>{task.rationale}</div> : null}
            {task.error ? <div style={{ fontSize: 12, color: palette.danger }}>{task.error}</div> : null}
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              {task.status === 'created' && task.issueKey ? (
                <button style={button(false)} onClick={() => router.open({ target: 'issue', issueKey: task.issueKey })}>
                  Open {task.issueKey}
                </button>
              ) : null}
              {task.status === 'pending-approval' && task.proposalId ? (
                <button style={button(true)} onClick={() => onApprove(task)}>
                  Approve &amp; create
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [issueKey, setIssueKey] = useState(null);
  const [mode, setMode] = useState('detecting');
  const [selected, setSelected] = useState(null);
  const [showList, setShowList] = useState(false);
  const [search, setSearch] = useState('');
  const [proposal, setProposal] = useState(null);
  const [actionMsg, setActionMsg] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let context = null;
      let history = null;
      try {
        context = await view.getContext();
      } catch {
        context = null;
      }
      try {
        history = await view.createHistory();
      } catch {
        history = null;
      }
      if (cancelled) return;

      const panelKey = context && context.extension && context.extension.issue && context.extension.issue.key;
      const isPanel = Boolean(panelKey);
      const key = panelKey || extractIssueKey(context, history);
      setMode(isPanel ? 'panel' : 'workspace');
      setIssueKey(key);

      if (!key) {
        setError('No SignalGraph issue selected. Open an incident and choose “Open full incident”.');
        return;
      }
      try {
        const result = await invoke('getIncidentContext', { issueKey: key });
        if (!cancelled) setData(result);
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const nodes = useMemo(() => {
    const raw = (data && data.graph && data.graph.nodes) || [];
    if (!search.trim()) return raw;
    const needle = search.trim().toLowerCase();
    return raw.map((node) => {
      const text = String(node.data.label || '').toLowerCase();
      return { ...node, style: { ...node.style, opacity: text.includes(needle) ? 1 : 0.2 } };
    });
  }, [data, search]);

  const edges = useMemo(() => (data && data.graph && data.graph.edges) || [], [data]);

  if (mode === 'detecting') {
    return <div style={{ padding: 16, color: palette.subtle, fontFamily: 'system-ui' }}>Loading SignalGraph...</div>;
  }
  if (error) {
    return <div style={{ padding: 16, color: palette.danger, fontFamily: 'system-ui' }}>{error}</div>;
  }
  if (!data) {
    return <div style={{ padding: 16, color: palette.subtle, fontFamily: 'system-ui' }}>Loading incident context...</div>;
  }
  if (data.forbidden || data.graphStatus === 'forbidden') {
    return (
      <div style={{ padding: 16, color: palette.danger, fontFamily: 'system-ui' }}>
        You do not have permission to view {issueKey} or its SignalGraph evidence.
      </div>
    );
  }

  const { incident, correlation, evidence, observations, graphStatus } = data;
  const isPanel = mode === 'panel';
  const openFull = async () => {
    if (!issueKey) return;
    const projectKey = issueKey.split('-')[0];
    try {
      await router.navigate({
        target: 'module',
        moduleKey: 'signalgraph-incident-page',
        projectKey,
        path: `/incident/${issueKey}`,
      });
    } catch (e) {
      setActionMsg(`Could not open the full incident page: ${e}`);
    }
  };
  const backToIssue = async () => {
    try {
      await router.open({ target: 'issue', issueKey });
    } catch (e) {
      setActionMsg(`Could not open the Jira issue: ${e}`);
    }
  };

  const reload = async () => {
    if (!issueKey) return;
    try {
      setData(await invoke('getIncidentContext', { issueKey }));
    } catch (e) {
      setActionMsg(`Reload failed: ${e}`);
    }
  };

  const approveTask = async (task) => {
    try {
      const r = await invoke('approveProposal', { proposalId: task.proposalId });
      if (r.ok) {
        setActionMsg(`Created ${r.taskIssueKey || r.remediationIssueKey}.`);
        await reload();
      } else {
        setActionMsg(`Approve failed: ${r.error}`);
      }
    } catch (e) {
      setActionMsg(`Error: ${e}`);
    }
  };

  const header = (
    <header
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        alignItems: 'center',
        padding: isPanel ? 0 : '12px 16px',
        borderBottom: isPanel ? 'none' : `1px solid ${palette.border}`,
        background: palette.canvas,
      }}
    >
      <strong style={{ fontSize: isPanel ? 16 : 18 }}>{issueKey}</strong>
      {incident ? <span style={chip(incident.state, palette.brand)}>{incident.state}</span> : null}
      {incident && incident.severity ? <span style={chip(incident.severity, palette.danger)}>{incident.severity}</span> : null}
      {incident && incident.triage ? <span style={chip('triage', palette.warning)}>triage</span> : null}
      {data.demo ? <span style={chip('Demo data', palette.warning)}>Demo data</span> : null}
      {incident ? (
        <span style={{ fontSize: 13, color: palette.subtle }}>
          {incident.assetId} &middot; owner: {incident.ownerAccountId || 'unmapped'} &middot; {incident.occurrenceCount} observation(s)
        </span>
      ) : (
        <span style={{ fontSize: 13, color: palette.subtle }}>No SignalGraph incident linked to this issue.</span>
      )}
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {isPanel ? (
          <button style={button(true)} onClick={openFull} disabled={!incident}>Open full incident</button>
        ) : (
          <button style={button(false)} onClick={backToIssue}>Back to Jira issue</button>
        )}
      </div>
    </header>
  );

  const graphStatusLine = (
    <div style={{ fontSize: 12, color: palette.subtle }}>
      {graphStatus === 'ok'
        ? 'Teamwork Graph: connected (teams enriched as the current user).'
        : `Teamwork Graph: ${graphStatus || 'unavailable'} — showing labelled local mapping.`}
    </div>
  );

  const toolbar = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', margin: '8px 0' }}>
      <Legend />
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search nodes"
        style={{ marginLeft: 'auto', padding: '6px 8px', borderRadius: 6, border: `1px solid ${palette.border}`, minWidth: 160 }}
      />
      <button style={button(false)} onClick={() => setShowList((v) => !v)}>
        {showList ? 'Show graph' : 'Show list view'}
      </button>
    </div>
  );

  const workspaceBody = showList ? (
    <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
      <NodeTable nodes={nodes} edges={edges} onSelect={setSelected} />
    </div>
  ) : (
    <div style={{ flex: 1, minHeight: 0, padding: 16 }}>
      <GraphCanvas nodes={nodes} edges={edges} height="100%" onNodeClick={setSelected} />
    </div>
  );

  if (!isPanel) {
    return (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', fontFamily: 'system-ui, sans-serif', color: palette.text, background: palette.sunken }}>
        {header}
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, background: palette.canvas }}>
            <div style={{ padding: '8px 16px 0' }}>
              {graphStatusLine}
              {toolbar}
            </div>
            {workspaceBody}
          </div>
          <aside style={{ width: 360, borderLeft: `1px solid ${palette.border}`, overflow: 'auto', padding: 16, background: palette.canvas, boxSizing: 'border-box' }}>
            <DemoScope scope={data.demoScope} />
            <Section title="Incident" compact><IncidentSummary data={data} /></Section>
            <Section title="Evidence" compact><EvidenceList evidence={evidence} observations={observations} /></Section>
            <Section title="Timeline" compact>
              <div style={{ fontSize: 13, color: palette.subtle }}>
                First seen {(correlation && correlation.firstSeen) || (incident && incident.firstSeen) || '—'} &middot; last seen {incident && incident.lastSeen ? incident.lastSeen : '—'}
              </div>
            </Section>
            <Section title="Follow-up tasks" compact>
              <TaskPlan tasks={data.tasks} onApprove={approveTask} />
            </Section>
            <Section title="Approvals" compact>
              <Approvals
                issueKey={issueKey}
                proposal={proposal}
                setProposal={setProposal}
                actionMsg={actionMsg}
                setActionMsg={setActionMsg}
              />
            </Section>
          </aside>
        </div>
        <DetailsDrawer node={selected} observations={observations} onClose={() => setSelected(null)} />
      </div>
    );
  }

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', color: palette.text, padding: 16 }}>
      {header}
      {incident ? (
        <>
          <DemoScope scope={data.demoScope} />
          <Section title="Incident summary"><IncidentSummary data={data} /></Section>
          <Section title="Context graph (provenance per node)">
            {graphStatusLine}
            {toolbar}
            {showList ? (
              <NodeTable nodes={nodes} edges={edges} onSelect={setSelected} />
            ) : (
              <GraphCanvas nodes={nodes} edges={edges} height={320} onNodeClick={setSelected} showFit={false} />
            )}
          </Section>
          <Section title="Evidence"><EvidenceList evidence={evidence} observations={observations} /></Section>
          <Section title="Follow-up tasks">
            <TaskPlan tasks={data.tasks} onApprove={approveTask} />
          </Section>
          <Section title="Approvals">
            <Approvals
              issueKey={issueKey}
              proposal={proposal}
              setProposal={setProposal}
              actionMsg={actionMsg}
              setActionMsg={setActionMsg}
            />
          </Section>
          <DetailsDrawer node={selected} observations={observations} onClose={() => setSelected(null)} />
        </>
      ) : null}
    </div>
  );
}
