import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const fmtMinutes = (m) => {
  if (m == null || !Number.isFinite(m)) return null;
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${(m / 60).toFixed(1).replace(/\.0$/, '')}h`;
  return `${(m / 1440).toFixed(1).replace(/\.0$/, '')}d`;
};

const fmtFactValue = (fact) => {
  const num = Number(fact.value).toLocaleString();
  const symbols = { USD: '$', EUR: '€', GBP: '£' };
  if (symbols[fact.unit]) return `${symbols[fact.unit]}${num}`;
  if (fact.key === 'billingExposure' && fact.unit) return `${fact.unit} ${num}`;
  return fact.unit ? `${num}${fact.unit === 'm' ? 'm' : fact.unit === '%' ? '%' : ` ${fact.unit}`}` : num;
};

const healthWord = (h) => (h ? h.charAt(0).toUpperCase() + h.slice(1) : 'Unknown');
const initials = (name) =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || '?';
// Display name only — never surface a raw account ID as if it were a person.
const personName = (incident) => (incident && incident.assigneeDisplayName) || null;

// Bridge calls can occasionally never settle in embedded contexts; never let
// startup hang forever on a blank/loading panel.
function withTimeout(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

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
      <span style={chip('Affected', palette.danger)}>🔴 Affected — own signal</span>
      <span style={chip('Working', palette.success)}>🟢 Working — own signal</span>
      <span style={chip('No signal', palette.disabled)}>⚪ No signal yet — unknown</span>
      <span style={chip('Configured', palette.accent)}>Configured dependency</span>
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
                <td style={{ padding: '6px 8px' }}>{fmtDate(meta.freshness || meta.lastVerifiedAt)}</td>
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
                <td style={{ padding: '6px 8px' }}>{fmtDate(meta.lastVerifiedAt)}</td>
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
            <div style={{ color: palette.subtle, fontSize: 12 }}>{fmtDate(item.observedAt || item.fetchedAt)}</div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const card = {
  background: palette.canvas,
  border: `1px solid ${palette.border}`,
  borderRadius: 10,
  padding: 14,
  minWidth: 0,
};

const cardTitle = {
  fontSize: 12,
  fontWeight: 700,
  color: palette.subtle,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  margin: '0 0 8px',
};

function ScopeTiles({ facts, note, scenarioLabel, demo }) {
  if (!facts || !facts.length) return null;
  return (
    <div>
      {scenarioLabel ? (
        <div style={{ fontSize: 11, fontWeight: 700, color: palette.warning, marginBottom: 4 }}>
          {demo ? 'Demo scope — ' : ''}{scenarioLabel}
        </div>
      ) : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {facts.map((fact) => (
          <div key={fact.key} style={{ background: palette.sunken, border: `1px solid ${palette.border}`, borderRadius: 8, padding: '5px 9px', minWidth: 78 }}>
            <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2 }}>{fmtFactValue(fact)}</div>
            <div style={{ fontSize: 10, color: palette.subtle }}>{fact.label}</div>
          </div>
        ))}
      </div>
      {note ? <div style={{ fontSize: 11, color: palette.subtle, marginTop: 5 }}>{note}</div> : null}
    </div>
  );
}

function Briefing({ briefing, demo, compact }) {
  if (!briefing) return null;
  const { problem, affected, owner, startHere } = briefing;
  const steps = compact ? startHere.slice(0, 3) : startHere;
  const direct = affected.direct || {};

  const scrollToTasks = () => {
    const el = document.getElementById('sg-tasks');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={card}>
          <h4 style={cardTitle}>⚠️ What happened</h4>
          <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.35 }}>{briefing.headline}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            <span style={chip(`Service health: ${healthWord(problem.health)}${problem.observedStatus != null ? ` · HTTP ${problem.observedStatus}` : ''}`, HEALTH_COLORS[problem.health] || palette.disabled)}>
              Service health: {healthWord(problem.health)}{problem.observedStatus != null ? ` · HTTP ${problem.observedStatus}` : ''}
            </span>
            {problem.severity ? <span style={chip(problem.severity, palette.danger)}>{problem.severity}</span> : null}
            {problem.state ? <span style={chip(problem.state, palette.brand)}>{problem.state}</span> : null}
            {demo ? <span style={chip('Demo data', palette.warning)}>Demo data</span> : null}
          </div>
          <dl style={{ margin: '10px 0 0', fontSize: 13, lineHeight: 1.5, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 10, rowGap: 2 }}>
            <dt style={{ color: palette.subtle }}>Service</dt><dd style={{ margin: 0, fontWeight: 600 }}>{direct.label || problem.assetId || '—'}</dd>
            {problem.signalType ? (<><dt style={{ color: palette.subtle }}>Signal</dt><dd style={{ margin: 0 }}>{problem.signalType.replace(/_/g, ' ')}</dd></>) : null}
            <dt style={{ color: palette.subtle }}>First seen</dt><dd style={{ margin: 0 }}>{fmtDate(problem.firstSeen)}{problem.ageMinutes != null ? ` (${fmtMinutes(problem.ageMinutes)} ago)` : ''}</dd>
            <dt style={{ color: palette.subtle }}>Latest signal</dt><dd style={{ margin: 0 }}>{fmtDate(problem.lastSeen)}</dd>
            <dt style={{ color: palette.subtle }}>Observations</dt><dd style={{ margin: 0 }}>{problem.occurrenceCount} correlated — exact retries not double-counted</dd>
            {problem.verificationReopens > 0 ? (
              <>
                <dt style={{ color: palette.subtle }}>Reopened</dt>
                <dd style={{ margin: 0, color: palette.danger, fontWeight: 600 }}>
                  {problem.verificationReopens}× after premature “Done” — confirm screen power, heartbeat and proof-of-play before finishing again
                </dd>
              </>
            ) : null}
          </dl>
        </div>

        <div style={{ ...card, borderColor: palette.brand }}>
          <h4 style={cardTitle}>🧭 Start here</h4>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
            <span aria-hidden style={{ width: 32, height: 32, borderRadius: '50%', flex: '0 0 auto', background: owner.unmapped ? palette.sunken : palette.brand, color: owner.unmapped ? palette.subtle : '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, border: `1px solid ${palette.border}` }}>
              {owner.name ? initials(owner.name) : '?'}
            </span>
            <div style={{ fontSize: 13, minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{owner.name || (owner.unmapped ? 'No owner mapped — in triage' : owner.teamRef || 'Unassigned')}</div>
              <div style={{ color: palette.subtle }}>{[owner.teamRef, owner.group ? `group ${owner.group}` : null].filter(Boolean).join(' · ') || 'SignalGraph will not guess an owner'}</div>
            </div>
          </div>
          {owner.skills && owner.skills.length ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
              {owner.skills.map((s) => (<span key={s} style={chip(s, palette.accent)}>{s}</span>))}
            </div>
          ) : null}
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 }}>
            {steps.map((step) => (
              <li key={`${step.kind}-${step.title}`} style={{ marginBottom: 5 }}>
                <strong>{step.title}.</strong> <span style={{ color: palette.subtle }}>{step.detail}</span>
                {step.action && step.action.type === 'approve-task' ? (
                  <span>{' '}<button style={{ ...button(true), padding: '2px 8px', fontSize: 12 }} onClick={scrollToTasks}>{step.action.label || 'Review below'}</button></span>
                ) : null}
                {step.action && step.action.type === 'open-issue' ? (
                  <span>{' '}<button style={{ ...button(false), padding: '2px 8px', fontSize: 12 }} onClick={() => router.open({ target: 'issue', issueKey: step.action.issueKey })}>{step.action.label || `Open ${step.action.issueKey}`}</button></span>
                ) : null}
              </li>
            ))}
          </ol>
          {briefing.inMotion && briefing.inMotion.length ? (
            <div style={{ fontSize: 12, marginTop: 8 }}>
              <button style={{ ...button(false), padding: '3px 8px', fontSize: 12 }} onClick={scrollToTasks}>
                {briefing.inMotion.length} follow-up task{briefing.inMotion.length === 1 ? '' : 's'} already created ↓
              </button>
              {briefing.needsDecision && briefing.needsDecision.length ? (
                <span style={{ color: palette.warning, fontWeight: 600 }}> · {briefing.needsDecision.length} awaiting your approval</span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div style={card}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ minWidth: 180, flex: '0 1 240px' }}>
            <h4 style={cardTitle}>🎯 Directly affected</h4>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <strong>{direct.label || '—'}</strong>
              <span style={chip(healthWord(direct.health), HEALTH_COLORS[direct.health] || palette.disabled)}>{healthWord(direct.health)}</span>
            </div>
            <div style={{ fontSize: 12, color: palette.subtle, marginTop: 4 }}>
              {[direct.teamRef, direct.runbookPageId ? `runbook p. ${direct.runbookPageId}` : null].filter(Boolean).join(' · ') || 'No team/runbook mapped'}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 260 }}>
            <h4 style={cardTitle}>Downstream services ({affected.downstreamCount || 0}) — by their own signals</h4>
            {affected.alsoSignalling && affected.alsoSignalling.length ? (
              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: palette.danger }}>🔴 Also signalling ({affected.alsoSignalling.length})</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                  {affected.alsoSignalling.map((s) => (
                    <button
                      key={s.label}
                      title={s.summary || s.teamRef || ''}
                      onClick={() => s.incidentKey && router.open({ target: 'issue', issueKey: s.incidentKey })}
                      style={{ ...button(false), padding: '4px 8px', fontSize: 12, borderColor: palette.danger, color: palette.danger, textAlign: 'left' }}
                    >
                      <strong>{s.label}</strong>{s.incidentKey ? ` · ${s.incidentKey}` : ''}{s.teamRef ? <span style={{ display: 'block', fontSize: 10, color: palette.subtle }}>{s.teamRef}</span> : null}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {affected.working && affected.working.length ? (
              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: palette.success }}>🟢 Working ({affected.working.length})</div>
                <div style={{ fontSize: 12, color: palette.subtle, marginTop: 2 }}>
                  {(compact ? affected.working.slice(0, 4) : affected.working).map((s) => s.label).join(', ')}
                  {compact && affected.working.length > 4 ? ` …and ${affected.working.length - 4} more` : ''}
                </div>
              </div>
            ) : null}
            {affected.noSignal && affected.noSignal.length ? (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: palette.subtle }}>⚪ No signal yet ({affected.noSignal.length}) — unknown, dependency only</div>
                <div style={{ fontSize: 12, color: palette.subtle, marginTop: 2 }}>
                  {(compact ? affected.noSignal.slice(0, 4) : affected.noSignal.slice(0, 8)).map((s) => s.label).join(', ')}
                  {affected.noSignal.length > (compact ? 4 : 8) ? ` …and ${affected.noSignal.length - (compact ? 4 : 8)} more` : ''}
                  {' '}— not affected on current evidence; verify before declaring wider impact.
                </div>
              </div>
            ) : null}
            {!affected.downstreamCount ? (
              <div style={{ fontSize: 13, color: palette.subtle }}>No downstream services mapped for this asset.</div>
            ) : null}
            {!affected.alsoSignalling?.length && !affected.working?.length && affected.noSignal?.length ? (
              <div style={{ fontSize: 12, color: palette.text, marginTop: 4 }}>
                Summary: <strong>1 service affected</strong> ({direct.label || 'this service'}). Everything downstream is unconfirmed — not down.
              </div>
            ) : null}
          </div>
        {affected.adSchedule && affected.adSchedule.length ? (
          <div style={{ flexBasis: '100%' }}>
            <h4 style={cardTitle}>📺 Ads scheduled on this screen today — proof-of-play is the count that matters</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {affected.adSchedule.map((ad, i) => (
                <div key={`${ad.client || ''}-${ad.campaign || ''}-${i}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline', fontSize: 13, borderBottom: `1px solid ${palette.border}`, paddingBottom: 4 }}>
                  <strong>{ad.campaign || 'Campaign'}</strong>
                  <span style={{ color: palette.subtle }}>{ad.client}</span>
                  <span style={chip(`${ad.playsBookedToday ?? '—'} plays booked${ad.window ? ` · ${ad.window}` : ''}`, palette.brand)}>{ad.playsBookedToday ?? '—'} plays booked</span>
                  {ad.valueKES != null ? <span style={{ color: palette.subtle }}>KES {Number(ad.valueKES).toLocaleString()} booked value</span> : null}
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: palette.subtle, marginTop: 4 }}>
              These are the advertisers to notify for this screen — from today’s schedule for this screen only, not the whole network.
            </div>
          </div>
        ) : null}
        {affected.scopeFacts && affected.scopeFacts.length ? (
            <div style={{ flex: '0 1 330px', minWidth: 220 }}>
              <ScopeTiles facts={affected.scopeFacts} note={affected.scopeNote} scenarioLabel={affected.scenarioLabel} demo={demo} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function IncidentSummary({ data }) {
  const { incident, correlation } = data;
  if (!incident) return null;
  const row = (label, value) =>
    value ? (
      <div style={{ display: 'flex', gap: 8, padding: '3px 0' }}>
        <span style={{ color: palette.subtle, minWidth: 108, flex: '0 0 auto' }}>{label}</span>
        <span style={{ minWidth: 0 }}>{value}</span>
      </div>
    ) : null;
  const watcherNames = (incident.watchers || []).map((w) => w.displayName).filter(Boolean);
  return (
    <div style={{ fontSize: 13, color: palette.text, lineHeight: 1.5 }}>
      {row('Service', <strong>{incident.assetId}</strong>)}
      {row('State', `${incident.state || '—'}${incident.triage ? ' · triage (no owner mapped)' : ''}`)}
      {row('Severity', incident.severity || 'unspecified')}
      {row('Owner', personName(incident) || (incident.triage ? 'Unmapped — triage' : 'Unassigned'))}
      {row('Team', incident.teamRef)}
      {row('Group', incident.assigneeGroup)}
      {row('Skills', incident.skills && incident.skills.length ? incident.skills.join(', ') : null)}
      {row('Watchers', watcherNames.length ? watcherNames.join(', ') : null)}
      {row('Assignment', incident.assignmentRationale)}
      {row('Routing', incident.ruleId || incident.routingRationale)}
      {row('SLA due', incident.slaDueAt ? `${fmtDate(incident.slaDueAt)}${incident.slaMinutes != null ? ` (${incident.slaMinutes}m target)` : ''}` : null)}
      {row('First signal', fmtDate((correlation && correlation.firstSeen) || incident.firstSeen))}
      {row('Latest signal', fmtDate(incident.lastSeen))}
      {row('Signal', incident.signalType ? incident.signalType.replace(/_/g, ' ') : null)}
    </div>
  );
}

function Approvals({ issueKey, proposal, setProposal, onNotify, onExecuted }) {
  const [busy, setBusy] = useState(null); // 'propose' | 'approve' | null

  const propose = async () => {
    setBusy('propose');
    try {
      const p = await invoke('createProposal', {
        issueKey,
        proposalPayload: { summary: `Remediation for ${issueKey}` },
      });
      setProposal(p);
      onNotify(
        `Step 1 done: proposal created (pending). Now click “Approve & create linked remediation” — it expires ${fmtDate(p.expiresAt)}. Nothing has been created in Jira yet.`,
        'info'
      );
    } catch (e) {
      onNotify(`Could not create the proposal: ${e}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const approve = async () => {
    if (!proposal || busy) return;
    setBusy('approve');
    try {
      const r = await invoke('approveProposal', { proposalId: proposal.proposalId });
      if (r.ok) {
        const key = r.remediationIssueKey;
        setProposal({ ...proposal, status: 'executed', remediationIssueKey: key });
        onNotify(
          key
            ? `Created linked remediation ${key} (linked to ${issueKey}). Open it from the button below — a human still needs to do the remediation work itself.`
            : 'Proposal approved and executed.',
          'success',
          key
        );
        if (onExecuted) await onExecuted();
      } else if (r.error === 'expired') {
        setProposal({ ...proposal, status: 'expired' });
        onNotify('This proposal expired (15-minute window). Click “Propose remediation” again, then approve promptly.', 'error');
      } else {
        onNotify(`Approve failed: ${r.error}. Nothing was created — check the proposal state and try again.`, 'error');
      }
    } catch (e) {
      onNotify(`Approve failed: ${e}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const now = Date.now();
  const locallyExpired =
    proposal && proposal.status === 'pending' && proposal.expiresAt && now > Date.parse(proposal.expiresAt);
  const effectiveStatus = !proposal ? null : locallyExpired ? 'expired' : proposal.status;
  const executed = effectiveStatus === 'executed';
  const expired = effectiveStatus === 'expired';
  const pending = effectiveStatus === 'pending';

  return (
    <div>
      {!proposal ? (
        <div style={{ fontSize: 13, color: palette.subtle, lineHeight: 1.5 }}>
          <strong style={{ color: palette.text }}>Two steps:</strong> (1) propose a remediation, then (2) approve it.
          Nothing is created in Jira until you approve, and a proposal expires after 15 minutes.
        </div>
      ) : (
        <div style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Proposal <code>{proposal.proposalId}</code></span>
          <span style={chip(effectiveStatus, executed ? palette.success : expired ? palette.danger : palette.warning)}>
            {executed ? 'approved & executed' : expired ? 'expired' : 'pending approval'}
          </span>
          {pending && proposal.expiresAt ? (
            <span style={{ color: palette.subtle, fontSize: 12 }}>expires {fmtDate(proposal.expiresAt)}</span>
          ) : null}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button
          style={button(!pending)}
          onClick={propose}
          disabled={busy !== null || pending}
          title={pending ? 'A proposal is already pending — approve it or let it expire' : 'Step 1: create an immutable remediation proposal'}
        >
          {busy === 'propose' ? 'Proposing…' : executed || expired ? 'Propose a new remediation' : '1 · Propose remediation'}
        </button>
        <button
          style={button(pending)}
          onClick={approve}
          disabled={busy !== null || !pending}
          title={pending ? 'Step 2: execute — creates a linked Jira remediation issue' : 'Create a proposal first (step 1)'}
        >
          {busy === 'approve'
            ? 'Creating remediation…'
            : executed
              ? 'Remediation created ✓'
              : expired
                ? 'Proposal expired'
                : '2 · Approve & create linked remediation'}
        </button>
      </div>

      {!proposal ? (
        <div style={{ fontSize: 12, color: palette.subtle, marginTop: 6 }}>The Approve button activates once a proposal exists.</div>
      ) : null}
      {executed && proposal.remediationIssueKey ? (
        <div style={{ marginTop: 8 }}>
          <button style={button(false)} onClick={() => router.open({ target: 'issue', issueKey: proposal.remediationIssueKey })}>
            Open {proposal.remediationIssueKey}
          </button>
        </div>
      ) : null}
      {expired ? (
        <div style={{ fontSize: 12, color: palette.danger, marginTop: 6 }}>This proposal expired without creating anything. Propose a new one above.</div>
      ) : null}
    </div>
  );
}

function ActionBanner({ banner, onDismiss }) {
  if (!banner) return null;
  const colors = {
    success: { border: palette.success, bg: '#E6FCF3', fg: palette.success },
    error: { border: palette.danger, bg: '#FFECEA', fg: palette.danger },
    info: { border: palette.brand, bg: '#E9F2FF', fg: palette.brand },
  }[banner.kind] || { border: palette.border, bg: palette.sunken, fg: palette.text };
  return (
    <div
      role="status"
      style={{
        display: 'flex', gap: 10, alignItems: 'flex-start',
        border: `1px solid ${colors.border}`, background: colors.bg, borderRadius: 8,
        padding: '10px 12px', fontSize: 13, lineHeight: 1.45,
      }}
    >
      <span aria-hidden>{banner.kind === 'success' ? '✅' : banner.kind === 'error' ? '⛔' : 'ℹ️'}</span>
      <span style={{ flex: 1, minWidth: 0 }}>{banner.text}</span>
      {banner.issueKey ? (
        <button style={{ ...button(false), flex: '0 0 auto' }} onClick={() => router.open({ target: 'issue', issueKey: banner.issueKey })}>
          Open {banner.issueKey}
        </button>
      ) : null}
      <button style={{ ...button(false), flex: '0 0 auto', padding: '2px 8px' }} onClick={onDismiss} aria-label="Dismiss">×</button>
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
          <dt style={{ color: palette.subtle }}>Freshness</dt><dd style={{ margin: '0 0 6px' }}>{fmtDate(meta.freshness || meta.lastVerifiedAt)}</dd>
          <dt style={{ color: palette.subtle }}>Observed status</dt><dd style={{ margin: '0 0 6px' }}>{meta.observedStatus ?? '—'}</dd>
          <dt style={{ color: palette.subtle }}>Observation summary</dt><dd style={{ margin: 0 }}>{meta.observationSummary || '—'}</dd>
        </dl>
      </Section>

      <Section title="Recent observations" compact>
        {observations && observations.length ? (
          observations.slice(0, 6).map((obs) => (
            <div key={obs.id} style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 8, marginTop: 8 }}>
              <div style={{ fontSize: 13 }}>
                <strong>{obs.kind}</strong> <span style={{ color: palette.subtle }}>{fmtDate(obs.observedAt || obs.fetchedAt)}</span>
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
  const statusLabel = { created: 'Created', 'pending-approval': 'Needs your approval', failed: 'Failed', skipped: 'Skipped' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
          <div
            key={task.templateKey}
            style={{
              border: `1px solid ${task.status === 'pending-approval' ? palette.warning : palette.border}`,
              borderLeft: `3px solid ${color}`,
              borderRadius: 8,
              padding: '8px 10px',
              background: task.status === 'pending-approval' ? '#FFFAE6' : palette.canvas,
            }}
          >
            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 13 }}>{task.summary}</strong>
              <span style={chip(statusLabel[task.status] || task.status, color)}>{statusLabel[task.status] || task.status}</span>
            </div>
            <div style={{ fontSize: 12, color: palette.subtle, marginTop: 3 }}>
              {[task.role ? `Owner: ${task.role}` : null, task.requiresApproval ? 'Human approval required' : 'Created automatically']
                .filter(Boolean)
                .join(' · ')}
            </div>
            <div style={{ fontSize: 12, color: palette.subtle }}>
              {task.assigneeDisplayName ? `Assignee: ${task.assigneeDisplayName}` : 'Assignee: unassigned'}
              {task.assigneeGroup ? ` · ${task.assigneeGroup}` : ''}
              {task.skills && task.skills.length ? ` · ${task.skills.join(', ')}` : ''}
            </div>
            {task.rationale ? <div style={{ fontSize: 12, color: palette.subtle }}>{task.rationale}</div> : null}
            {task.error ? <div style={{ fontSize: 12, color: palette.danger }}>{task.error}</div> : null}
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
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
          </div>
        );
      })}
    </div>
  );
}


const BOARD_COLUMNS = [
  { id: 'todo', label: 'To Do', color: palette.subtle },
  { id: 'inprogress', label: 'In Progress', color: palette.brand },
  { id: 'done', label: 'Done', color: palette.success },
];

function BoardView({ notify }) {
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dragOver, setDragOver] = useState(null);
  const [busyKey, setBusyKey] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await withTimeout(invoke('getBoard'), 25000, '__timeout__');
    setLoading(false);
    if (res === '__timeout__') {
      notify('Board timed out loading — press Refresh.', 'error');
      return;
    }
    setBoard(res);
  }, [notify]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    loadRef.current();
  }, []);

  const openCard = (card) => {
    if (card.kind === 'incident') {
      const projectKey = String(card.issueKey).split('-')[0];
      router
        .navigate({ target: 'module', moduleKey: 'signalgraph-incident-page', projectKey, path: `/incident/${card.issueKey}` })
        .catch((e) => notify(`Could not open ${card.issueKey}: ${e}`, 'error'));
    } else if (card.issueKey) {
      router.open({ target: 'issue', issueKey: card.issueKey }).catch((e) => notify(`Could not open ${card.issueKey}: ${e}`, 'error'));
    }
  };

  const moveCard = async (card, targetCategory) => {
    if (!card.issueKey || card.column === targetCategory || busyKey) return;
    setBusyKey(card.issueKey);
    try {
      const res = await invoke('transitionIssueCard', { issueKey: card.issueKey, kind: card.kind, targetCategory });
      if (res && res.ok) {
        notify(`${card.issueKey} moved to ${res.statusName || targetCategory}.`, 'success');
      } else if (res && res.refused) {
        notify(`Cannot finish ${card.issueKey} yet: ${res.detail}`, 'error');
      } else {
        notify(`Could not move ${card.issueKey}: ${(res && res.error) || 'unknown error'}`, 'error');
      }
    } catch (e) {
      notify(`Could not move ${card.issueKey}: ${e}`, 'error');
    } finally {
      setBusyKey(null);
      await load();
    }
  };

  const approveTask = async (item) => {
    if (!item.proposalId || busyKey) return;
    setBusyKey(item.proposalId);
    try {
      const r = await invoke('approveProposal', { proposalId: item.proposalId });
      if (r.ok) {
        notify(`Created ${r.taskIssueKey || r.remediationIssueKey} for “${item.title}”.`, 'success', r.taskIssueKey || r.remediationIssueKey);
      } else {
        notify(`Approve failed: ${r.error}`, 'error');
      }
    } catch (e) {
      notify(`Approve failed: ${e}`, 'error');
    } finally {
      setBusyKey(null);
      await load();
    }
  };

  const summary = board && board.summary;
  const active = (summary && summary.activeIncidents) || [];
  const approvals = (board && board.awaitingApprovals) || [];

  const moveButton = (card) => {
    if (!card.issueKey) return null;
    if (card.column === 'todo') return { label: 'Start →', target: 'inprogress', primary: true };
    if (card.column === 'inprogress') return { label: 'Mark done ✓', target: 'done', primary: true };
    return { label: 'Reopen', target: 'inprogress', primary: false };
  };

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', color: palette.text, background: palette.sunken, minHeight: '100vh', padding: 20 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 20, margin: 0 }}>Tasks board</h1>
        <span style={{ color: palette.subtle, fontSize: 13 }}>
          {active.length
            ? `${active.length} incident${active.length === 1 ? '' : 's'} need attention — drag cards or use the buttons.`
            : 'All clear — nothing needs attention.'}
        </span>
        <span style={{ marginLeft: 'auto' }}>
          <button style={button(false)} onClick={load} disabled={loading}>{loading ? 'Refreshing…' : '↻ Refresh'}</button>
        </span>
      </div>

      {approvals.length ? (
        <div style={{ ...card, marginTop: 14, borderColor: palette.warning }}>
          <h4 style={cardTitle}>✋ Awaiting approval ({approvals.length}) — nothing is created in Jira until approved</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {approvals.map((item) => (
              <div key={item.proposalId || `${item.parentKey}-${item.templateKey}`} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
                <span
                  aria-hidden
                  style={{ width: 28, height: 28, borderRadius: '50%', background: palette.warning, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flex: '0 0 auto' }}
                >
                  {initials(item.assigneeDisplayName || '?')}
                </span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <strong>{item.title}</strong>
                  <span style={{ color: palette.subtle }}> · for {item.parentKey}{item.assigneeDisplayName ? ` · ${item.assigneeDisplayName}` : ' · unassigned'}</span>
                </span>
                <button
                  style={{ ...button(true), padding: '5px 12px' }}
                  disabled={!item.proposalId || busyKey === item.proposalId}
                  onClick={() => approveTask(item)}
                >
                  {busyKey === item.proposalId ? 'Creating…' : 'Approve & create'}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {loading && !board ? (
        <div style={{ marginTop: 20, color: palette.subtle, fontSize: 13 }}>Loading board…</div>
      ) : board ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginTop: 14, alignItems: 'start' }}>
          {BOARD_COLUMNS.map((col) => (
            <div
              key={col.id}
              onDragOver={(e) => { e.preventDefault(); setDragOver(col.id); }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                try {
                  const card = JSON.parse(e.dataTransfer.getData('text/plain'));
                  moveCard(card, col.id);
                } catch {}
              }}
              style={{
                background: dragOver === col.id ? '#E9F2FF' : palette.sunken,
                border: `1px solid ${dragOver === col.id ? palette.brand : palette.border}`,
                borderRadius: 10,
                padding: 12,
                minHeight: 160,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
                <strong style={{ color: col.color, fontSize: 15 }}>{col.label}</strong>
                <span style={chip(String((board.columns[col.id] || []).length), col.color)}>{(board.columns[col.id] || []).length}</span>
              </div>
              {(board.columns[col.id] || []).map((card) => {
                const move = moveButton(card);
                return (
                  <div
                    key={`${card.kind}-${card.issueKey || card.parentKey}-${card.templateKey || ''}`}
                    draggable={Boolean(card.issueKey)}
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify(card))}
                    style={{
                      background: palette.canvas,
                      border: `1px solid ${palette.border}`,
                      borderLeft: `4px solid ${card.kind === 'incident' ? palette.danger : palette.brand}`,
                      borderRadius: 8,
                      padding: '10px 12px',
                      marginBottom: 8,
                      cursor: card.issueKey ? 'grab' : 'default',
                    }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>{card.title}</div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                      <span
                        aria-hidden
                        style={{ width: 26, height: 26, borderRadius: '50%', background: card.assigneeDisplayName ? palette.brand : palette.sunken, color: card.assigneeDisplayName ? '#fff' : palette.subtle, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, border: `1px solid ${palette.border}`, flex: '0 0 auto' }}
                      >
                        {initials(card.assigneeDisplayName || '?')}
                      </span>
                      <span style={{ fontSize: 13 }}>{card.assigneeDisplayName || card.teamRef || 'Unassigned'}</span>
                      <span style={{ fontSize: 12, color: palette.subtle, marginLeft: 'auto' }}>
                        {card.issueKey || card.parentKey}
                        {card.kind === 'task' && card.parentKey ? ` · ${card.parentKey}` : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                      <button style={{ ...button(false), padding: '4px 10px', fontSize: 12 }} onClick={() => openCard(card)}>
                        {card.kind === 'incident' ? 'Open briefing' : `Open ${card.issueKey}`}
                      </button>
                      {move ? (
                        <button
                          style={{ ...(move.primary ? button(true) : button(false)), padding: '4px 10px', fontSize: 12 }}
                          disabled={busyKey === card.issueKey}
                          onClick={() => moveCard(card, move.target)}
                        >
                          {busyKey === card.issueKey ? 'Moving…' : move.label}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {(board.columns[col.id] || []).length === 0 ? (
                <div style={{ fontSize: 12, color: palette.subtle }}>Nothing here.</div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      <div style={{ fontSize: 12, color: palette.subtle, marginTop: 12 }}>
        Tip: the Jira tabs above (Summary, List, …) are Jira’s own project views. This SignalGraph tab is the simple monitoring board — incidents land here when signals arrive and clear only when monitoring confirms recovery.
      </div>
    </div>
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
  const [loadingStage, setLoadingStage] = useState('starting');
  const [banner, setBanner] = useState(null);
  const notify = (text, kind = 'info', issueKey) => setBanner({ text, kind, issueKey: issueKey || null });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingStage('connecting to Jira…');
      const context = await withTimeout(view.getContext(), 4000, null);
      if (cancelled) return;

      const panelKey = context && context.extension && context.extension.issue && context.extension.issue.key;
      const isPanel = Boolean(panelKey);

      // createHistory is only needed to read the route on the full-page
      // workspace. In the issue panel it is unnecessary and can hang, which
      // previously left the panel stuck on "Loading SignalGraph..." forever.
      let history = null;
      if (!isPanel) {
        setLoadingStage('reading the incident route…');
        history = await withTimeout(view.createHistory(), 3000, null);
        if (cancelled) return;
      }

      const key = panelKey || extractIssueKey(context, history);
      setMode(isPanel ? 'panel' : 'workspace');
      setIssueKey(key);

      if (!key) {
        if (!isPanel) {
          setMode('board');
          return;
        }
        setError('No SignalGraph issue selected. Open an incident and choose “Open full incident”.');
        return;
      }
      setLoadingStage(`loading ${key} context…`);
      try {
        const result = await withTimeout(
          invoke('getIncidentContext', { issueKey: key }),
          25000,
          '__timeout__'
        );
        if (cancelled) return;
        if (result === '__timeout__') {
          setError(`Timed out after 25s loading ${key}. The app backend may be busy — please retry.`);
          return;
        }
        setData(result);
      } catch (e) {
        if (!cancelled) setError(`Failed to load ${key}: ${String(e)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const fromServer = data && data.proposals && data.proposals.find((p) => p.status === 'pending') || (data && data.proposals && data.proposals[0]);
    if (fromServer) {
      setProposal((prev) => (!prev || prev.proposalId === fromServer.proposalId ? fromServer : prev));
    }
  }, [data]);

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
    return (
      <div style={{ padding: 16, color: palette.subtle, fontFamily: 'system-ui', fontSize: 13 }}>
        Loading SignalGraph… ({loadingStage})
      </div>
    );
  }
  if (error) {
    return <div style={{ padding: 16, color: palette.danger, fontFamily: 'system-ui' }}>{error}</div>;
  }
  if (mode === 'board') {
    return (
      <div style={{ fontFamily: 'system-ui, sans-serif', color: palette.text }}>
        {banner ? (
          <div style={{ padding: '12px 20px 0' }}>
            <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />
          </div>
        ) : null}
        <BoardView notify={notify} />
      </div>
    );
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
      notify(`Could not open the full incident page: ${e}`, 'error');
    }
  };
  const backToIssue = async () => {
    try {
      await router.open({ target: 'issue', issueKey });
    } catch (e) {
      notify(`Could not open the Jira issue: ${e}`, 'error');
    }
  };

  const reload = async () => {
    if (!issueKey) return;
    try {
      setData(await invoke('getIncidentContext', { issueKey }));
    } catch (e) {
      notify(`Reload failed: ${e}`, 'error');
    }
  };

  const approveTask = async (task) => {
    try {
      const r = await invoke('approveProposal', { proposalId: task.proposalId });
      if (r.ok) {
        notify(`Created ${r.taskIssueKey || r.remediationIssueKey} for “${task.summary}”.`, 'success', r.taskIssueKey || r.remediationIssueKey);
        await reload();
      } else {
        notify(`Approve failed: ${r.error}. Nothing was created for “${task.summary}”.`, 'error');
      }
    } catch (e) {
      notify(`Approve failed: ${e}`, 'error');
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
          {incident.assetId} &middot; {(data.briefing && data.briefing.owner.name) || (data.briefing && data.briefing.owner.teamRef) || 'unmapped'} &middot; {incident.occurrenceCount} {incident.occurrenceCount === 1 ? 'observation' : 'observations'}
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
    <NodeTable nodes={nodes} edges={edges} onSelect={setSelected} />
  ) : (
    <GraphCanvas nodes={nodes} edges={edges} height={560} onNodeClick={setSelected} />
  );

  if (!isPanel) {
    return (
      <div style={{ minHeight: '100vh', fontFamily: 'system-ui, sans-serif', color: palette.text, background: palette.sunken }}>
        {header}
        {banner ? (
          <div style={{ padding: '12px 16px 0' }}>
            <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />
          </div>
        ) : null}
        <div style={{ padding: '12px 16px 0' }}>
          <Briefing briefing={data.briefing} demo={data.demo} />
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 320, padding: '12px 16px 16px' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>Impact graph</strong>
              <span style={{ fontSize: 12, color: palette.subtle }}>Click a node for evidence &amp; freshness. Colour = that service’s own signal (red affected · green working · grey no signal yet).</span>
              <span style={{ marginLeft: 'auto' }}>{graphStatusLine}</span>
            </div>
            <div style={{ background: palette.canvas, borderRadius: 10, padding: 12, marginTop: 8, border: `1px solid ${palette.border}` }}>
              {toolbar}
              {workspaceBody}
            </div>
          </div>
          <aside style={{ width: 380, flex: '0 1 380px', margin: '12px 16px 16px 0', padding: 16, boxSizing: 'border-box', background: palette.canvas, border: `1px solid ${palette.border}`, borderRadius: 10 }}>
            <Section title="Evidence — why we believe this" compact><EvidenceList evidence={evidence} observations={observations} /></Section>
            <div id="sg-tasks" style={{ scrollMarginTop: 12 }}>
              <Section title="Follow-up tasks" compact>
                <TaskPlan tasks={data.tasks} onApprove={approveTask} />
              </Section>
            </div>
            <Section title="Details" compact><IncidentSummary data={data} /></Section>
            <Section title="Timeline" compact>
              <div style={{ fontSize: 13, color: palette.subtle, lineHeight: 1.6 }}>
                {(data.briefing && data.briefing.timeline || []).map((t) => (
                  <div key={t.label}>{t.label}: {fmtDate(t.at)}</div>
                ))}
                {!(data.briefing && data.briefing.timeline || []).length ? '—' : null}
              </div>
            </Section>
            <Section title="Approvals" compact>
              <Approvals
                issueKey={issueKey}
                proposal={proposal}
                setProposal={setProposal}
                onNotify={notify}
                onExecuted={reload}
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
      {banner ? (
        <div style={{ marginTop: 12 }}>
          <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />
        </div>
      ) : null}
      {incident ? (
        <>
          <div style={{ marginTop: 12 }}>
            <Briefing briefing={data.briefing} demo={data.demo} compact />
          </div>
          <Section title="Context graph (provenance per node)">
            {graphStatusLine}
            {toolbar}
            {showList ? (
              <NodeTable nodes={nodes} edges={edges} onSelect={setSelected} />
            ) : (
              <GraphCanvas nodes={nodes} edges={edges} height={320} onNodeClick={setSelected} showFit={false} />
            )}
          </Section>
          <Section title="Incident summary"><IncidentSummary data={data} /></Section>
          <Section title="Evidence"><EvidenceList evidence={evidence} observations={observations} /></Section>
          <div id="sg-tasks" style={{ scrollMarginTop: 12 }}>
            <Section title="Follow-up tasks">
              <TaskPlan tasks={data.tasks} onApprove={approveTask} />
            </Section>
          </div>
          <Section title="Approvals">
            <Approvals
              issueKey={issueKey}
              proposal={proposal}
              setProposal={setProposal}
              onNotify={notify}
              onExecuted={reload}
            />
          </Section>
          <DetailsDrawer node={selected} observations={observations} onClose={() => setSelected(null)} />
        </>
      ) : null}
    </div>
  );
}
