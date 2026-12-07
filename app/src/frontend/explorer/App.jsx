import React, { useEffect, useState } from 'react';
import ReactFlow, { Background, Controls, MiniMap } from 'reactflow';
import { invoke } from '@forge/bridge';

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
});

const Section = ({ title, children }) => (
  <section style={{ marginTop: 16 }}>
    <h3 style={{ fontSize: 14, color: palette.subtle, textTransform: 'uppercase', letterSpacing: 0.5, margin: '0 0 8px' }}>
      {title}
    </h3>
    {children}
  </section>
);

export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [actionMsg, setActionMsg] = useState(null);
  const [showList, setShowList] = useState(false);

  useEffect(() => {
    invoke('getIncidentContext')
      .then(setData)
      .catch((e) => setError(String(e)));
  }, []);

  if (error) return <div style={{ padding: 16, color: palette.danger, fontFamily: 'system-ui' }}>Explorer error: {error}</div>;
  if (!data) return <div style={{ padding: 16, color: palette.subtle, fontFamily: 'system-ui' }}>Loading incident context...</div>;

  const { issueKey, incident, correlation, evidence, graph, graphStatus } = data;
  const labelById = Object.fromEntries((graph.nodes || []).map((n) => [n.id, String(n.data.label).replace(/\n/g, ' ')]));

  const propose = async () => {
    try {
      const p = await invoke('createProposal', { proposalPayload: { summary: `Remediation for ${issueKey}` } });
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
    <div style={{ fontFamily: 'system-ui, sans-serif', color: palette.text, padding: 16 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <strong style={{ fontSize: 16 }}>{issueKey}</strong>
        {incident ? <span style={chip(incident.state, palette.brand)}>{incident.state}</span> : null}
        {incident && incident.severity ? <span style={chip(incident.severity, palette.danger)}>{incident.severity}</span> : null}
        {incident && incident.triage ? <span style={chip('triage', palette.warning)}>triage</span> : null}
        {incident ? (
          <span style={{ fontSize: 13, color: palette.subtle }}>
            {incident.assetId} &middot; owner: {incident.ownerAccountId || 'unmapped'} &middot; {incident.occurrenceCount} observation(s)
          </span>
        ) : (
          <span style={{ fontSize: 13, color: palette.subtle }}>No SignalGraph incident linked to this issue.</span>
        )}
      </header>

      {incident ? (
        <>
          <Section title="Context graph (provenance per node)">
            <div style={{ fontSize: 12, color: palette.subtle, marginBottom: 6 }}>
              {graphStatus === 'ok'
                ? 'Teamwork Graph: connected (teams enriched as the current user).'
                : `Teamwork Graph: ${graphStatus || 'unavailable'} — showing labelled local mapping.`}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 8 }}>
              <span style={chip('Service', '#0C66E4')}>Service</span>
              <span style={chip('Affected', '#974F0C')}>Affected</span>
              <span style={chip('Owner', '#44546F')}>Owner</span>
              <span style={chip('Incident', '#0C66E4')}>Incident</span>
              <span style={chip('Runbook', '#216E4E')}>Runbook</span>
              <span style={chip('Release', '#974F0C')}>Release</span>
              <span style={chip('Team', '#6554C0')}>Team (Teamwork Graph)</span>
              <button style={{ marginLeft: 'auto' }} onClick={() => setShowList((v) => !v)}>
                {showList ? 'Show graph' : 'Show list view'}
              </button>
            </div>

            {showList ? (
              <div style={{ border: `1px solid ${palette.border}`, borderRadius: 8, padding: 12 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: palette.subtle }}>
                      <th style={{ padding: '4px 8px' }}>Relationship</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(graph.edges || []).map((e) => (
                      <tr key={e.id} style={{ borderTop: `1px solid ${palette.border}` }}>
                        <td style={{ padding: '6px 8px' }}>
                          <strong>{labelById[e.source] || e.source}</strong>
                          {'  →  '}
                          <strong>{labelById[e.target] || e.target}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ height: 460, border: `1px solid ${palette.border}`, borderRadius: 8, background: palette.canvas }}>
                <ReactFlow
                  nodes={graph.nodes}
                  edges={graph.edges}
                  fitView
                  fitViewOptions={{ padding: 0.2, minZoom: 0.85, maxZoom: 1.2 }}
                  minZoom={0.5}
                  maxZoom={1.5}
                  nodesDraggable
                  nodesConnectable={false}
                >
                  <Background />
                  <Controls />
                  <MiniMap pannable zoomable />
                </ReactFlow>
              </div>
            )}
          </Section>

          <Section title="Evidence">
            {evidence && evidence.length ? (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {evidence.map((e) => (
                  <li key={e.id} style={{ fontSize: 13, color: palette.text }}>
                    <strong>{e.kind}</strong> — {e.summary} <span style={{ color: palette.subtle }}>({e.provenance})</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div style={{ fontSize: 13, color: palette.subtle }}>No evidence attached yet.</div>
            )}
          </Section>

          <Section title="Timeline">
            <div style={{ fontSize: 13, color: palette.subtle }}>
              First seen {correlation ? correlation.firstSeen : incident.firstSeen} &middot; last seen {incident.lastSeen}
            </div>
          </Section>

          <Section title="Approvals">
            {proposal ? (
              <div style={{ fontSize: 13 }}>
                Proposal <code>{proposal.proposalId}</code> — status {proposal.status}
              </div>
            ) : (
              <div style={{ fontSize: 13, color: palette.subtle }}>No pending proposals.</div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button onClick={propose}>Propose remediation</button>
              <button onClick={approve} disabled={!proposal}>
                Approve &amp; create linked remediation
              </button>
            </div>
            {actionMsg ? <div style={{ fontSize: 12, color: palette.subtle, marginTop: 6 }}>{actionMsg}</div> : null}
          </Section>
        </>
      ) : null}
    </div>
  );
}
