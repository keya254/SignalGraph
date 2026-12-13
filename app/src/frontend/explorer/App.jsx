import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, router, view } from '@forge/bridge';

// Atlassian design tokens (SignalGraph design system): primary #1868DB,
// text #172B4D, surface #F7F8F9, critical #C9372C, warning #B65C02,
// healthy #216E4E, AI intelligence #6554C0, secondary #626F86, borders #DFE1E6.
const palette = {
  canvas: '#FFFFFF',
  sunken: '#F7F8F9',
  text: '#172B4D',
  subtle: '#626F86',
  border: '#DFE1E6',
  brand: '#1868DB',
  danger: '#C9372C',
  warning: '#B65C02',
  success: '#216E4E',
  accent: '#6554C0',
  disabled: '#626F86',
};

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

// React Flow is the largest dependency; load its chunk only when a graph is
// actually displayed so the overview/panel first paint stays fast.
const GraphCanvas = lazy(() => import('./GraphCanvas'));
const graphFallback = (height) => (
  <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#626F86', fontSize: 13 }}>
    Loading graph…
  </div>
);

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

function Legend() {
  const item = (color, label) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', fontSize: 12, color: palette.subtle }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: color, marginRight: 6 }} />
      {label}
    </span>
  );
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
      {item(palette.danger, 'Affected — own signal')}
      {item(palette.success, 'Working — own signal')}
      {item(palette.disabled, 'No signal yet — unknown')}
      {item(palette.accent, 'Configured dependency')}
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
  borderRadius: 8,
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

function Briefing({ briefing, demo, compact, onReviewTasks }) {
  if (!briefing) return null;
  const { problem, affected, owner, startHere } = briefing;
  const steps = compact ? startHere.slice(0, 3) : startHere;
  const direct = affected.direct || {};
  const facts =
    briefing.confirmedFacts && briefing.confirmedFacts.length ? briefing.confirmedFacts : [briefing.headline];
  const causes = briefing.possibleCauses || {
    hypotheses: [],
    note: 'Root cause is not confirmed from the available evidence.',
  };
  const businessImpact =
    briefing.businessImpact ||
    (affected.adSchedule && affected.adSchedule.length
      ? {
          ads: affected.adSchedule.map((a) => ({ ...a, atRisk: problem.state !== 'recovered' })),
          campaigns: affected.adSchedule.length,
          playsBooked: affected.adSchedule.reduce((s, a) => s + (a.playsBookedToday || 0), 0),
          valueKES: affected.adSchedule.reduce((s, a) => s + (a.valueKES || 0), 0),
        }
      : null);
  const evidenceSources = [
    problem.signalType ? `${String(problem.signalType).replace(/_/g, ' ')} monitoring` : null,
    problem.observationSummary || null,
    businessImpact ? 'monitor schedule + proof-of-play' : null,
    demo ? 'synthetic demo evidence' : null,
  ].filter(Boolean);

  const scrollToTasks = () => {
    if (onReviewTasks) {
      onReviewTasks();
      return;
    }
    const el = document.getElementById('sg-tasks');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const dot = (color) => (
    <span aria-hidden style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: color, marginRight: 6 }} />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...card, borderLeft: `3px solid ${palette.accent}`, borderRadius: 8 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span aria-hidden style={{ color: palette.accent, fontWeight: 700 }}>✦</span>
          <h4 style={{ ...cardTitle, color: palette.text, fontSize: 13, margin: 0, textTransform: 'none', letterSpacing: 0 }}>
            Incident briefing
          </h4>
          <span style={{ fontSize: 12, color: palette.subtle }}>
            Evidence-linked — confirmed facts first; possible causes are hypotheses, not conclusions.
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16, marginTop: 10 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: palette.subtle, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
              Confirmed facts
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.55 }}>
              {facts.map((fact, i) => (
                <li key={i} style={{ marginBottom: 3 }}>{fact}</li>
              ))}
            </ul>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: palette.subtle, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
              Possible causes — not confirmed
            </div>
            <div style={{ background: palette.sunken, border: `1px solid ${palette.border}`, borderRadius: 8, padding: '8px 10px', fontSize: 13, lineHeight: 1.5 }}>
              {causes.hypotheses.length ? (
                <ul style={{ margin: '0 0 6px', paddingLeft: 18 }}>
                  {causes.hypotheses.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              ) : null}
              <span style={{ color: palette.subtle }}>{causes.note}</span>
            </div>
          </div>
        </div>
        <div style={{ fontSize: 12, color: palette.subtle, marginTop: 10 }}>
          Evidence: {evidenceSources.length ? evidenceSources.join(' · ') : 'SignalGraph intake events'}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={{ ...card, borderRadius: 8 }}>
          <h4 style={cardTitle}>What happened</h4>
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
                  {problem.verificationReopens}× after premature “Done” — confirm service health before finishing again
                </dd>
              </>
            ) : null}
          </dl>
        </div>

        <div style={{ ...card, borderRadius: 8 }}>
          <h4 style={cardTitle}>Recommended response</h4>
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
        </div>
      </div>

      {businessImpact ? (
        <div style={{ ...card, borderRadius: 8 }}>
          <h4 style={cardTitle}>Business impact{demo ? ' — demo scope' : ''}</h4>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {businessImpact.ads.map((ad, i) => (
              <div key={`${ad.client || ''}-${ad.campaign || ''}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: i < businessImpact.ads.length - 1 ? `1px solid ${palette.border}` : 'none' }}>
                <span aria-hidden style={{ width: 28, height: 28, borderRadius: 6, background: palette.sunken, border: `1px solid ${palette.border}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: palette.subtle, flex: '0 0 auto' }}>▸</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong style={{ fontSize: 13 }}>{ad.campaign || 'Campaign'}</strong>
                  <span style={{ display: 'block', fontSize: 12, color: palette.subtle }}>
                    {ad.client}{ad.window ? ` · ${ad.window}` : ''}{ad.valueKES != null ? ` · KES ${Number(ad.valueKES).toLocaleString()} booked value` : ''}
                  </span>
                </span>
                <span style={{ textAlign: 'right' }}>
                  <strong style={{ fontSize: 13 }}>{ad.playsBookedToday ?? '—'} plays</strong>
                  <span style={{ display: 'block', fontSize: 11, color: ad.atRisk ? palette.warning : palette.disabled, fontWeight: 600 }}>
                    {ad.atRisk ? 'At risk' : 'Was at risk — verify proof-of-play'}
                  </span>
                </span>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 12, color: palette.subtle, marginTop: 8 }}>
            {businessImpact.campaigns} campaign{businessImpact.campaigns === 1 ? '' : 's'} · {businessImpact.playsBooked} scheduled plays
            {businessImpact.playsConfirmed != null ? ` · ${businessImpact.playsConfirmed} confirmed` : ''}
            {businessImpact.valueKES ? ` · KES ${Number(businessImpact.valueKES).toLocaleString()} booked` : ''} — the advertisers
            affected on this asset today, from today&apos;s schedule for this asset only.
          </div>
        </div>
      ) : null}

      {briefing.needsDecision && briefing.needsDecision.length ? (
        <div style={{ border: `1px solid ${palette.warning}`, background: '#FFFAE6', borderRadius: 8, padding: '12px 14px' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: palette.warning }}>Decision required</div>
          {briefing.needsDecision.map((d) => (
            <div key={d.templateKey} style={{ fontSize: 13, marginTop: 4 }}>
              {d.summary} <span style={{ color: palette.subtle }}>Requires human approval before it is created. Nothing is sent without your decision.</span>
            </div>
          ))}
          <button style={{ ...button(false), marginTop: 8 }} onClick={scrollToTasks}>Review proposed action</button>
        </div>
      ) : null}

      <div style={{ ...card, borderRadius: 8 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ minWidth: 180, flex: '0 1 240px' }}>
            <h4 style={cardTitle}>Directly affected</h4>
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
                <div style={{ fontSize: 12, fontWeight: 700, color: palette.danger }}>{dot(palette.danger)}Also signalling ({affected.alsoSignalling.length})</div>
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
                <div style={{ fontSize: 12, fontWeight: 700, color: palette.success }}>{dot(palette.success)}Working ({affected.working.length})</div>
                <div style={{ fontSize: 12, color: palette.subtle, marginTop: 2 }}>
                  {(compact ? affected.working.slice(0, 4) : affected.working).map((s) => s.label).join(', ')}
                  {compact && affected.working.length > 4 ? ` …and ${affected.working.length - 4} more` : ''}
                </div>
              </div>
            ) : null}
            {affected.noSignal && affected.noSignal.length ? (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: palette.subtle }}>{dot(palette.disabled)}Unknown impact ({affected.noSignal.length}) — dependency only, no signal yet</div>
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
          {affected.scopeFacts && affected.scopeFacts.length ? (
            <div style={{ flex: '0 1 330px', minWidth: 220 }}>
              <ScopeTiles facts={affected.scopeFacts} note={affected.scopeNote} scenarioLabel={affected.scenarioLabel} demo={demo} />
            </div>
          ) : null}
        </div>
        {briefing.inMotion && briefing.inMotion.length ? (
          <div style={{ fontSize: 12, marginTop: 8 }}>
            <button style={{ ...button(false), padding: '3px 8px', fontSize: 12 }} onClick={scrollToTasks}>
              {briefing.inMotion.length} follow-up task{briefing.inMotion.length === 1 ? '' : 's'} already created ↓
            </button>
          </div>
        ) : null}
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

function Approvals({ issueKey, proposal, setProposal, onNotify, onExecuted, existingRemediation, incidentState }) {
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
        `Proposal created — now approve it to create the linked remediation (expires ${fmtDate(p.expiresAt)}). Nothing is in Jira yet.`,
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
            ? `${r.alreadyExisted ? 'Already existed: reused' : 'Created linked remediation'} ${key} (linked to ${issueKey}, tagged sg-remediation-${String(issueKey).toLowerCase()}).`
            : 'Proposal approved and executed.',
          'success',
          key
        );
        if (onExecuted) await onExecuted();
      } else if (r.error === 'expired') {
        setProposal({ ...proposal, status: 'expired' });
        onNotify('This proposal expired (15-minute window) — nothing was created. Propose again below.', 'error');
      } else if (r.error === 'incident_recovered') {
        onNotify('This incident has already recovered — no remediation issue is created for a problem that no longer exists.', 'error');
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
  const expired = effectiveStatus === 'expired';
  const pending = effectiveStatus === 'pending';

  // Already-created remediation (found by deterministic label, or executed
  // this session): show it, never offer to create a second one.
  const existingKey =
    (existingRemediation && existingRemediation.issueKey) ||
    (proposal && proposal.remediationIssueKey) ||
    null;
  if (existingKey) {
    const label =
      (existingRemediation && existingRemediation.label) || `sg-remediation-${String(issueKey).toLowerCase()}`;
    return (
      <div style={{ fontSize: 13, lineHeight: 1.5 }}>
        <span style={chip('created', palette.success)}>Created</span>{' '}
        <strong>{existingKey}</strong> is the linked remediation for {issueKey} — tagged{' '}
        <code>{label}</code>, assigned per the incident owner, and linked from the incident. One remediation per
        incident: SignalGraph checks this tag before creating anything, so no duplicate can be created here.
        <div style={{ marginTop: 8 }}>
          <button style={button(true)} onClick={() => router.open({ target: 'issue', issueKey: existingKey })}>
            Open {existingKey}
          </button>
        </div>
      </div>
    );
  }

  // Issues are for current problems.
  if (incidentState === 'recovered') {
    return (
      <div style={{ fontSize: 13, color: palette.subtle, lineHeight: 1.5 }}>
        This incident has already recovered — no new remediation issue is needed. Any remaining communication work
        (for example advertiser all-clear notices) is in <strong>Follow-up tasks</strong>.
      </div>
    );
  }

  return (
    <div>
      <div style={{ fontSize: 13, color: palette.subtle, lineHeight: 1.5 }}>
        {pending
          ? `Proposal pending — approve to create ONE linked remediation issue (tagged sg-remediation-${String(issueKey).toLowerCase()}, assigned to the incident owner). Expires ${fmtDate(proposal.expiresAt)}.`
          : expired
            ? 'The last proposal expired without creating anything. Propose again when ready.'
            : 'Optional ad-hoc remediation beyond the follow-up tasks: propose it, approve it, and one linked issue is created — duplicates are prevented by tag.'}
      </div>
      <div style={{ marginTop: 10 }}>
        {pending ? (
          <button style={button(true)} onClick={approve} disabled={busy !== null}>
            {busy === 'approve' ? 'Creating remediation…' : 'Approve & create linked remediation'}
          </button>
        ) : (
          <button style={button(true)} onClick={propose} disabled={busy !== null}>
            {busy === 'propose' ? 'Proposing…' : expired ? 'Propose remediation again' : 'Propose remediation'}
          </button>
        )}
      </div>
      {expired ? (
        <div style={{ fontSize: 12, color: palette.danger, marginTop: 6 }}>Expired proposals create nothing — the button above starts a fresh one.</div>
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
      <span aria-hidden style={{ fontWeight: 700, color: colors.fg }}>{banner.kind === 'success' ? '✓' : banner.kind === 'error' ? '!' : 'i'}</span>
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

function TaskPlan({ tasks, onApprove, onRepropose, incidentState }) {
  if (!tasks || !tasks.length) {
    return <div style={{ fontSize: 13, color: palette.subtle }}>No follow-up tasks configured for this incident.</div>;
  }
  const statusLabel = { created: 'Created', 'pending-approval': 'Needs your approval', failed: 'Failed', skipped: 'Skipped' };
  const proposalExpired = (task) =>
    task.status === 'pending-approval' &&
    (task.proposalStatus === 'expired' ||
      task.proposalStatus === 'not_found' ||
      (task.proposalExpiresAt && task.proposalStatus !== 'executed' && Date.now() > Date.parse(task.proposalExpiresAt)));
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
            {task.status === 'pending-approval' && incidentState === 'recovered' && !task.recoveryOnly ? (
              <div style={{ fontSize: 12, color: palette.warning, fontWeight: 600 }}>
                Incident already recovered — approve only if this work is still needed (issues are for current problems).
              </div>
            ) : null}
            {task.status === 'pending-approval' && proposalExpired(task) ? (
              <div style={{ fontSize: 12, color: palette.danger, fontWeight: 600 }}>
                Proposal expired{task.proposalExpiresAt ? ` (${fmtDate(task.proposalExpiresAt)})` : ''} — nothing was created. Create a fresh proposal, then approve it.
              </div>
            ) : task.status === 'pending-approval' && task.proposalExpiresAt ? (
              <div style={{ fontSize: 12, color: palette.subtle }}>Proposal expires {fmtDate(task.proposalExpiresAt)} — approve before then, or re-propose.</div>
            ) : null}
            {task.error ? <div style={{ fontSize: 12, color: palette.danger }}>{task.error}</div> : null}
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              {task.status === 'created' && task.issueKey ? (
                <button style={button(false)} onClick={() => router.open({ target: 'issue', issueKey: task.issueKey })}>
                  Open {task.issueKey}
                </button>
              ) : null}
              {task.status === 'pending-approval' && task.proposalId && !proposalExpired(task) ? (
                <button style={button(true)} onClick={() => onApprove(task)}>
                  Approve &amp; create
                </button>
              ) : null}
              {task.status === 'pending-approval' && proposalExpired(task) && onRepropose ? (
                <button style={button(true)} onClick={() => onRepropose(task)}>
                  Create fresh proposal
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}


function OverviewView({ notify, onOpenIncident }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const res = await withTimeout(invoke('getOverview'), 25000, '__timeout__');
    if (!silent) setLoading(false);
    if (res === '__timeout__') {
      if (!silent) notify('Overview timed out loading — press Refresh.', 'error');
      return;
    }
    setOverview(res);
    setLastUpdated(new Date());
  }, [notify]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    loadRef.current();
  }, []);

  // Silent auto-refresh so fleet/incident cards reflect new incoming signals
  // and fixes without a manual reload (skipped while the tab is hidden).
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) loadRef.current(true);
    }, 15000);
    return () => clearInterval(id);
  }, []);

  const openIncident = (keyName) => {
    // Internal navigation first: this view already runs inside the
    // signalgraph-incident-page module, so router.navigate to the same
    // module is a no-op in Forge (clicking View incident did nothing).
    // When the parent App provides onOpenIncident, switch views in place.
    if (onOpenIncident) {
      onOpenIncident(keyName);
      return;
    }
    const projectKey = String(keyName).split('-')[0];
    router
      .navigate({ target: 'module', moduleKey: 'signalgraph-incident-page', projectKey, path: `/incident/${keyName}` })
      .catch((e) => notify(`Could not open ${keyName}: ${e}`, 'error'));
  };

  const dot = (color) => (
    <span aria-hidden style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: color, marginRight: 6 }} />
  );
  const tile = (label, value, sub, valueColor) => (
    <div style={{ ...card, borderRadius: 8, padding: 14 }}>
      <div style={{ fontSize: 12, color: palette.subtle }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.2, color: valueColor || palette.text }}>{value}</div>
      <div style={{ fontSize: 12, color: palette.subtle }}>{sub}</div>
    </div>
  );

  const active = (overview && overview.active) || [];
  const counts = (overview && overview.counts) || {};
  const fleetCounts = overview && overview.fleet && overview.fleet.counts;
  const businessImpact = overview && overview.businessImpact;
  const monitoring = overview && overview.monitoring;

  // Operations graph: every monitored asset, coloured by its own latest
  // signal. Shown even with zero active incidents so the fleet picture is
  // always there; red/amber nodes open their incident on click.
  const fleetAssets = (overview && overview.fleet && overview.fleet.assets) || [];
  const fleetNodeStyle = (status) => {
    const colors = {
      down: [palette.danger, '#FFECEA'],
      degraded: ['#B65C02', '#FFFAE6'],
      working: [palette.success, '#E6FCF3'],
      unknown: ['#B3BAC5', palette.sunken],
    }[status] || ['#B3BAC5', palette.sunken];
    return {
      width: 240,
      padding: 10,
      borderRadius: 8,
      border: `1.5px solid ${colors[0]}`,
      background: colors[1],
      fontSize: 12,
      lineHeight: 1.4,
      fontWeight: 600,
      color: palette.text,
      whiteSpace: 'pre-wrap',
    };
  };
  const fleetNodes = fleetAssets.map((a, idx) => ({
    id: a.externalId,
    position: { x: (idx % 6) * 270, y: Math.floor(idx / 6) * 120 },
    data: {
      label: `${a.location || a.externalId}\n${a.statusLabel}`,
      meta: { health: a.status, incidentKey: a.incidentKey || null, externalId: a.externalId },
    },
    style: fleetNodeStyle(a.status),
  }));
  const fleetIdSet = new Set(fleetAssets.map((a) => a.externalId));
  const fleetEdges = [];
  fleetAssets.forEach((a) => {
    (a.impactedServices || []).forEach((dst) => {
      if (fleetIdSet.has(dst)) {
        fleetEdges.push({
          id: `${a.externalId}->${dst}`,
          source: a.externalId,
          target: dst,
          type: 'smoothstep',
          markerEnd: { type: 'arrowclosed', color: '#B3BAC5' },
          style: { stroke: '#B3BAC5', strokeWidth: 1.5 },
        });
      }
    });
  });
  const fleetGraphHeight = Math.max(300, Math.ceil(fleetAssets.length / 6) * 120 + 60);

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', color: palette.text, background: palette.sunken, minHeight: '100vh', padding: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span aria-hidden style={{ width: 34, height: 34, borderRadius: 8, background: palette.brand, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 16 }}>S</span>
        <div>
          <h1 style={{ fontSize: 20, margin: 0, lineHeight: 1.2 }}>SignalGraph</h1>
          <div style={{ fontSize: 12, color: palette.subtle }}>Incident intelligence &amp; operations</div>
        </div>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          {monitoring && monitoring.enabledSources > 0 ? (
            <span style={chip('connected', palette.success)}>Monitoring connected · {monitoring.enabledSources} source{monitoring.enabledSources === 1 ? '' : 's'}</span>
          ) : monitoring ? (
            <span style={chip('none', palette.warning)}>No monitoring source configured</span>
          ) : null}
          {lastUpdated ? (
            <span style={{ fontSize: 12, color: palette.subtle }}>
              <span aria-hidden style={{ color: palette.success }}>●</span> Live — updated {lastUpdated.toLocaleTimeString()} · auto-refreshes 15s
            </span>
          ) : null}
          <button style={button(false)} onClick={() => load()} disabled={loading}>{loading ? 'Refreshing…' : '↻ Refresh'}</button>
        </span>
      </div>
      <div style={{ color: palette.subtle, fontSize: 13, marginTop: 8 }}>
        Operational health at a glance. Manage and drag tasks on Jira&apos;s Board (project sidebar → Board); open an
        incident for its briefing, business impact and recommended response.
      </div>

      {loading && !overview ? (
        <>
          <style>{`@keyframes sgPulse { 0%,100% { opacity: .45; } 50% { opacity: 1; } }`}</style>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12, marginTop: 14 }} aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} style={{ ...card, borderRadius: 8, animation: 'sgPulse 1.2s ease-in-out infinite' }}>
                <div style={{ height: 12, width: '55%', borderRadius: 6, background: palette.border, marginBottom: 10 }} />
                <div style={{ height: 26, width: '35%', borderRadius: 6, background: palette.border, marginBottom: 10 }} />
                <div style={{ height: 12, width: '75%', borderRadius: 6, background: palette.border }} />
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12, color: palette.subtle, fontSize: 13 }}>Loading overview…</div>
        </>
      ) : overview ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12, marginTop: 14 }}>
            {tile(
              'Active incidents',
              counts.activeIncidents || 0,
              counts.highPriorityActive ? `${counts.highPriorityActive} high priority` : 'No high-priority incidents',
              counts.activeIncidents ? palette.danger : palette.text
            )}
            {tile(
              'Monitored assets',
              fleetCounts ? fleetCounts.total : '—',
              fleetCounts ? `${fleetCounts.withActiveIncident} with an active incident` : 'No asset mappings yet'
            )}
            {tile(
              'Affected campaigns',
              businessImpact && businessImpact.hasData ? businessImpact.campaignsAffected : '—',
              businessImpact && businessImpact.hasData ? `${businessImpact.scheduledPlays} scheduled plays at risk` : 'No quantified impact recorded',
              businessImpact && businessImpact.hasData ? palette.warning : palette.text
            )}
            {tile(
              'Pending approvals',
              counts.awaitingApproval || 0,
              counts.awaitingApproval ? 'Requires human action' : 'Nothing waiting on you',
              counts.awaitingApproval ? palette.brand : palette.text
            )}
          </div>

          {fleetCounts && fleetCounts.total > 0 ? (
            <div style={{ ...card, borderRadius: 8, marginTop: 12 }}>
              <h4 style={{ ...cardTitle, color: palette.text, textTransform: 'none', letterSpacing: 0, fontSize: 13 }}>Infrastructure health</h4>
              <div style={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', background: palette.sunken, border: `1px solid ${palette.border}` }}>
                {fleetCounts.down ? <div style={{ width: `${(fleetCounts.down / fleetCounts.total) * 100}%`, background: palette.danger }} /> : null}
                {fleetCounts.degraded ? <div style={{ width: `${(fleetCounts.degraded / fleetCounts.total) * 100}%`, background: '#E89B0C' }} /> : null}
                {fleetCounts.working ? <div style={{ width: `${(fleetCounts.working / fleetCounts.total) * 100}%`, background: palette.success }} /> : null}
                {fleetCounts.unknown ? <div style={{ width: `${(fleetCounts.unknown / fleetCounts.total) * 100}%`, background: '#B3BAC5' }} /> : null}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, marginTop: 8, fontSize: 13 }}>
                <span>{dot(palette.danger)}<strong>{fleetCounts.down}</strong> offline</span>
                <span>{dot('#E89B0C')}<strong>{fleetCounts.degraded}</strong> degraded</span>
                <span>{dot(palette.success)}<strong>{fleetCounts.working}</strong> working</span>
                <span>{dot('#B3BAC5')}<strong>{fleetCounts.unknown}</strong> no signal yet — unknown</span>
              </div>
              <div style={{ fontSize: 12, color: palette.subtle, marginTop: 6 }}>
                Derived from each asset&apos;s own latest incident or healthy heartbeat. Grey assets have never sent a
                signal (or their last signal is over 24h old) — SignalGraph cannot call them healthy; connect real
                monitoring heartbeats, or use the demo healthy-fleet report, to bring them green. This view
                auto-refreshes as new signals arrive.
              </div>
            </div>
          ) : null}

          {fleetCounts && fleetCounts.total > 0 ? (
            <div style={{ ...card, borderRadius: 8, marginTop: 12 }}>
              <h4 style={{ ...cardTitle, color: palette.text, textTransform: 'none', letterSpacing: 0, fontSize: 13 }}>Operations graph</h4>
              <div style={{ fontSize: 12, color: palette.subtle, marginBottom: 8 }}>
                All monitored assets by their own latest signal — green working, amber degraded, red offline, grey no
                signal yet (unknown). Arrows are configured dependencies. Click a red/amber asset to open its incident.
                Stays visible even when there are no active incidents.
              </div>
              <Suspense fallback={graphFallback(fleetGraphHeight)}>
                <GraphCanvas
                  nodes={fleetNodes}
                  edges={fleetEdges}
                  height={fleetGraphHeight}
                  onNodeClick={(node) => {
                    const meta = (node.data && node.data.meta) || {};
                    if (meta.incidentKey) openIncident(meta.incidentKey);
                    else notify(`${meta.externalId || node.id}: no active incident (${fleetAssets.find((a) => a.externalId === node.id)?.statusLabel || 'unknown'}).`, 'info');
                  }}
                />
              </Suspense>
            </div>
          ) : null}

          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 18 }}>
            <h2 style={{ fontSize: 16, margin: 0 }}>Active incidents</h2>
            <span style={{ fontSize: 12, color: palette.subtle }}>Priority: highest first</span>
          </div>

          {active.length === 0 ? (
            <div style={{ ...card, borderRadius: 8, marginTop: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: palette.success }}>All clear — no active incidents.</div>
              <div style={{ fontSize: 13, color: palette.subtle, marginTop: 4 }}>SignalGraph is monitoring in the background; new signals will appear here and on the Jira Board automatically.</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
              {active.map((inc) => {
                const owner = inc.owner || {};
                const progress = inc.taskProgress || { created: 0, total: 0, pendingApproval: 0, failed: 0 };
                const pct = progress.total ? Math.round((progress.created / progress.total) * 100) : 0;
                const priority = inc.priorityLabel || inc.severity;
                const priorityColor =
                  priority === 'Critical' || priority === 'High' || priority === 'critical' || priority === 'high'
                    ? palette.danger
                    : priority === 'Medium' || priority === 'medium'
                      ? palette.warning
                      : palette.disabled;
                const impactText = inc.impact
                  ? `${inc.impact.campaigns} campaign${inc.impact.campaigns === 1 ? '' : 's'} · ${inc.impact.plays} scheduled plays`
                  : ((inc.affected || {}).alsoSignalling || []).length
                    ? `${inc.affected.alsoSignalling.length} downstream service${inc.affected.alsoSignalling.length === 1 ? '' : 's'} also signalling`
                    : (inc.problem && inc.problem.observationSummary) || 'See the incident workspace for business impact';
                return (
                  <div key={inc.key} style={{ ...card, borderRadius: 8, padding: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 12, color: palette.subtle }}>{inc.key} · {inc.category || 'Service'} · {inc.assetId || ''}</span>
                      {priority ? <span style={{ marginLeft: 'auto' }}><span style={chip(priority, priorityColor)}>{priority}</span></span> : null}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.35, marginTop: 4 }}>{inc.headline}</div>
                    <div style={{ fontSize: 13, color: palette.subtle, marginTop: 2 }}>{impactText}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <span aria-hidden style={{ width: 24, height: 24, borderRadius: '50%', background: owner.name ? palette.brand : palette.sunken, color: owner.name ? '#fff' : palette.subtle, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, border: `1px solid ${palette.border}` }}>
                        {owner.name ? initials(owner.name) : '?'}
                      </span>
                      <span style={{ fontSize: 13 }}>{owner.name || owner.teamRef || 'No owner mapped — triage'}</span>
                      <span style={{ marginLeft: 'auto' }}><span style={chip(inc.state === 'open' ? 'Investigating' : inc.state || 'Investigating', palette.brand)}>{inc.state === 'open' ? 'Investigating' : inc.state || 'Investigating'}</span></span>
                    </div>
                    {progress.total > 0 ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                        <div style={{ flex: 1, height: 6, borderRadius: 3, background: palette.sunken, border: `1px solid ${palette.border}`, overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: palette.brand }} />
                        </div>
                        <span style={{ fontSize: 12, color: palette.subtle }}>{progress.created}/{progress.total} tasks</span>
                      </div>
                    ) : null}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, borderTop: `1px solid ${palette.border}`, paddingTop: 10 }}>
                      {progress.pendingApproval > 0 ? (
                        <span style={{ fontSize: 12, fontWeight: 600, color: palette.warning }}>{dot(palette.warning)}Approval required</span>
                      ) : progress.failed > 0 ? (
                        <span style={{ fontSize: 12, fontWeight: 600, color: palette.danger }}>{progress.failed} task{progress.failed === 1 ? '' : 's'} failed — see workspace</span>
                      ) : inc.verificationReopens > 0 ? (
                        <span style={{ fontSize: 12, color: palette.danger }}>Reopened {inc.verificationReopens}× — verify recovery first</span>
                      ) : (
                        <span />
                      )}
                      <button style={{ ...button(false), marginLeft: 'auto', borderRadius: 999 }} onClick={() => openIncident(inc.key)}>View incident</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {overview.recovered && overview.recovered.length ? (
            <div style={{ ...card, borderRadius: 8, marginTop: 14 }}>
              <h4 style={cardTitle}>Recently recovered</h4>
              {overview.recovered.map((inc) => (
                <div key={inc.key} style={{ fontSize: 13, padding: '3px 0' }}>
                  <strong>{inc.key}</strong> <span style={{ color: palette.subtle }}>{inc.assetId} — {inc.summary}</span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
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
  const [wsTab, setWsTab] = useState('overview');
  const [search, setSearch] = useState('');
  const [proposal, setProposal] = useState(null);
  const [loadingStage, setLoadingStage] = useState('starting');
  const [banner, setBanner] = useState(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);
  const notify = (text, kind = 'info', issueKey) => setBanner({ text, kind, issueKey: issueKey || null });

  const loadIncidentContext = useCallback(async (key, { silent = false } = {}) => {
    if (!key) return null;
    if (!silent) {
      setError(null);
      setData(null);
      setSelected(null);
      setWsTab('overview');
      setSearch('');
    }
    setLoadingStage(`loading ${key} context…`);
    try {
      const result = await withTimeout(invoke('getIncidentContext', { issueKey: key }), 25000, '__timeout__');
      if (result === '__timeout__') {
        if (!silent) setError(`Timed out after 25s loading ${key}. The app backend may be busy — please retry.`);
        return null;
      }
      setError(null);
      setData(result);
      setLastRefreshedAt(new Date());
      return result;
    } catch (e) {
      if (!silent) setError(`Failed to load ${key}: ${String(e)}`);
      return null;
    }
  }, []);

  // Overview -> incident navigation inside this module. router.navigate to
  // the same project-page module does not switch views (the iframe app is
  // already mounted and its startup effect runs once), so the overview
  // cards switch state in place instead.
  const openIncidentInternal = useCallback(
    (key) => {
      setIssueKey(key);
      setMode('workspace');
      loadIncidentContext(key);
    },
    [loadIncidentContext]
  );

  const backToOverview = useCallback(() => {
    setMode('overview');
    setData(null);
    setIssueKey(null);
    setError(null);
    setSelected(null);
    setWsTab('overview');
  }, []);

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
          setMode('overview');
          return;
        }
        setError('No SignalGraph issue selected. Open an incident and choose “Open full incident”.');
        return;
      }
      setLoadingStage(`loading ${key} context…`);
      await loadIncidentContext(key);
      if (cancelled) return;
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

  // Silent refresh while a workspace is open so the graph, tasks and health
  // reflect new incoming signals and fixes without a manual reload (and
  // without blanking the current view on failure).
  useEffect(() => {
    if (mode !== 'workspace' || !issueKey) return undefined;
    const id = setInterval(() => {
      if (!document.hidden) loadIncidentContext(issueKey, { silent: true });
    }, 30000);
    return () => clearInterval(id);
  }, [mode, issueKey, loadIncidentContext]);

  if (mode === 'detecting') {
    return (
      <div style={{ padding: 16, color: palette.subtle, fontFamily: 'system-ui', fontSize: 13 }}>
        Loading SignalGraph… ({loadingStage})
      </div>
    );
  }
  if (error) {
    return (
      <div style={{ padding: 16, color: palette.danger, fontFamily: 'system-ui' }}>
        {error}
        {mode === 'workspace' ? (
          <div style={{ marginTop: 12 }}>
          <button
            style={button(false)}
            onClick={async () => {
              const r = await loadIncidentContext(issueKey, { silent: true });
              notify(r ? 'Refreshed — graph, tasks and evidence are current.' : 'Refresh failed — still showing the last loaded data.', r ? 'success' : 'error');
            }}
          >
            ↻ Refresh
          </button>
          <button style={button(false)} onClick={backToOverview}>← All incidents</button>
          </div>
        ) : null}
      </div>
    );
  }
  if (mode === 'overview') {
    return (
      <div style={{ fontFamily: 'system-ui, sans-serif', color: palette.text }}>
        {banner ? (
          <div style={{ padding: '12px 20px 0' }}>
            <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />
          </div>
        ) : null}
        <OverviewView notify={notify} onOpenIncident={openIncidentInternal} />
      </div>
    );
  }
  if (!data) {
    return (
      <div style={{ padding: 16, fontFamily: 'system-ui', background: palette.sunken, minHeight: '100vh' }}>
        <style>{`@keyframes sgPulse { 0%,100% { opacity: .45; } 50% { opacity: 1; } }`}</style>
        <div aria-busy="true">
          <div style={{ ...card, borderRadius: 8, animation: 'sgPulse 1.2s ease-in-out infinite', marginBottom: 12 }}>
            <div style={{ height: 14, width: '30%', borderRadius: 6, background: palette.border, marginBottom: 10 }} />
            <div style={{ height: 22, width: '55%', borderRadius: 6, background: palette.border, marginBottom: 10 }} />
            <div style={{ height: 12, width: '40%', borderRadius: 6, background: palette.border }} />
          </div>
          <div style={{ ...card, borderRadius: 8, animation: 'sgPulse 1.2s ease-in-out infinite', height: 220 }} />
        </div>
        <div style={{ marginTop: 12, color: palette.subtle, fontFamily: 'system-ui', fontSize: 13 }}>Loading incident context…</div>
      </div>
    );
  }
  if (data.forbidden || data.graphStatus === 'forbidden') {
    return (
      <div style={{ padding: 16, color: palette.danger, fontFamily: 'system-ui' }}>
        You do not have permission to view {issueKey} or its SignalGraph evidence.
        <div style={{ marginTop: 12 }}>
          <button style={button(false)} onClick={backToOverview}>← All incidents</button>
        </div>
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
        const key = r.taskIssueKey || r.remediationIssueKey;
        notify(
          r.alreadyExisted
            ? `Already existed: reused ${key} for “${task.summary}” — no duplicate created.`
            : `Created ${key} for “${task.summary}”.`,
          'success',
          key
        );
        await reload();
      } else if (r.error === 'expired' || r.error === 'not_pending') {
        notify(`This proposal expired before anything was created for “${task.summary}”. Use “Create fresh proposal”, then approve it.`, 'error');
        await reload();
      } else {
        notify(`Approve failed: ${r.error}. Nothing was created for “${task.summary}”.`, 'error');
      }
    } catch (e) {
      notify(`Approve failed: ${e}`, 'error');
    }
  };

  const reproposeTask = async (task) => {
    try {
      const r = await invoke('createTaskProposal', { issueKey, taskKey: task.templateKey });
      if (r.ok && r.alreadyExisted) {
        notify(`Found existing ${r.issueKey} for “${task.summary}” — linked it instead of creating a duplicate.`, 'success', r.issueKey);
      } else if (r.ok && r.alreadyCreated) {
        notify(`“${task.summary}” was already created as ${r.issueKey}.`, 'success', r.issueKey);
      } else if (r.ok && r.alreadyExecuted) {
        notify(`“${task.summary}” was already executed as ${r.issueKey}.`, 'success', r.issueKey);
      } else if (r.ok && r.proposal) {
        notify(`Fresh proposal created for “${task.summary}” (expires ${fmtDate(r.proposal.expiresAt)}). Now approve it to create the task.`, 'info');
      } else {
        notify(`Could not re-propose “${task.summary}”: ${(r && r.error) || 'unknown error'}`, 'error');
      }
      await reload();
    } catch (e) {
      notify(`Could not re-propose “${task.summary}”: ${e}`, 'error');
    }
  };

  const briefingData = data.briefing || null;
  const problemData = (briefingData && briefingData.problem) || null;
  const friendlyWsState =
    incident && (incident.state === 'open' || incident.state === 'investigating') ? 'Investigating' : incident && incident.state;
  const downtimeLabel = (() => {
    if (!problemData) return null;
    if (problemData.state && problemData.state !== 'recovered' && problemData.ageMinutes != null) {
      return problemData.ageMinutes < 60 ? `${problemData.ageMinutes} min` : fmtMinutes(problemData.ageMinutes);
    }
    const first = problemData.firstSeen ? Date.parse(problemData.firstSeen) : NaN;
    const last = problemData.lastSeen ? Date.parse(problemData.lastSeen) : NaN;
    if (Number.isFinite(first) && Number.isFinite(last) && last >= first) {
      const mins = Math.round((last - first) / 60000);
      return mins < 60 ? `${mins} min` : fmtMinutes(mins);
    }
    return null;
  })();
  const statTile = (label, value, sub) => (
    <div style={{ flex: '1 1 160px', background: palette.sunken, border: `1px solid ${palette.border}`, borderRadius: 8, padding: '10px 12px' }}>
      <div style={{ fontSize: 12, color: palette.subtle }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>{value}</div>
      <div style={{ fontSize: 11, color: palette.subtle }}>{sub}</div>
    </div>
  );

  const header = isPanel ? (
    <header style={{ padding: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <strong style={{ fontSize: 16 }}>{issueKey}</strong>
        {incident ? <span style={chip(friendlyWsState, palette.brand)}>{friendlyWsState}</span> : null}
        {incident && incident.severity ? <span style={chip(incident.severity, palette.danger)}>{incident.severity}</span> : null}
        {incident && incident.triage ? <span style={chip('triage', palette.warning)}>triage</span> : null}
        {data.demo ? <span style={chip('Demo data', palette.warning)}>Demo data</span> : null}
        <span style={{ marginLeft: 'auto' }}>
          <button style={button(true)} onClick={openFull} disabled={!incident}>Open full incident</button>
        </span>
      </div>
      {incident ? (
        <div style={{ fontSize: 13, color: palette.subtle, marginTop: 4 }}>
          {(briefingData && briefingData.headline) || incident.assetId} &middot;{' '}
          {(briefingData && briefingData.owner.name) || (briefingData && briefingData.owner.teamRef) || 'unmapped'}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: palette.subtle, marginTop: 4 }}>No SignalGraph incident linked to this issue.</div>
      )}
    </header>
  ) : (
    <header style={{ padding: '16px 20px', borderBottom: `1px solid ${palette.border}`, background: palette.canvas }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: palette.subtle }}>Incidents / {issueKey}</span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          {incident && incident.severity ? (
            <span style={chip(`${incident.severity} priority`, palette.danger)}>{incident.severity} priority</span>
          ) : null}
          {lastRefreshedAt ? (
            <span style={{ fontSize: 12, color: palette.subtle }}>
              <span aria-hidden style={{ color: palette.success }}>●</span> Live — updated {lastRefreshedAt.toLocaleTimeString()} · auto-refreshes 30s
            </span>
          ) : null}
          <button
            style={button(false)}
            onClick={async () => {
              const r = await loadIncidentContext(issueKey, { silent: true });
              notify(r ? 'Refreshed — graph, tasks and evidence are current.' : 'Refresh failed — still showing the last loaded data.', r ? 'success' : 'error');
            }}
          >
            ↻ Refresh
          </button>
          <button style={button(false)} onClick={backToOverview}>← All incidents</button>
          <button style={button(false)} onClick={backToIssue}>Back to Jira issue</button>
        </span>
      </div>
      <h1 style={{ fontSize: 20, margin: '6px 0 0', lineHeight: 1.3 }}>
        {(briefingData && briefingData.headline) || issueKey}
      </h1>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {incident ? <span style={chip(friendlyWsState, palette.brand)}>{friendlyWsState}</span> : null}
        {incident && incident.environment ? <span style={chip(incident.environment, palette.disabled)}>{incident.environment}</span> : null}
        {incident && incident.verificationReopens > 0 ? (
          <span style={chip(`Reopened ${incident.verificationReopens}×`, palette.danger)}>Reopened {incident.verificationReopens}×</span>
        ) : null}
        {incident && incident.triage ? <span style={chip('triage — no owner mapped', palette.warning)}>triage</span> : null}
        {data.demo ? <span style={chip('Demo data', palette.warning)}>Demo data</span> : null}
        {!incident ? <span style={{ fontSize: 13, color: palette.subtle }}>No SignalGraph incident linked to this issue.</span> : null}
      </div>
      {incident ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 14 }}>
          {statTile('Downtime', downtimeLabel || '—', problemData ? 'since first signal' : '')}
          {statTile(
            'Campaigns affected',
            briefingData && briefingData.businessImpact ? briefingData.businessImpact.campaigns : '—',
            briefingData && briefingData.businessImpact ? 'on this asset today' : 'not quantified in evidence'
          )}
          {statTile(
            'Scheduled plays',
            briefingData && briefingData.businessImpact ? briefingData.businessImpact.playsBooked : '—',
            briefingData && briefingData.businessImpact ? 'booked today on this asset' : 'not quantified in evidence'
          )}
        </div>
      ) : null}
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
    <Suspense fallback={graphFallback(560)}>
      <GraphCanvas nodes={nodes} edges={edges} height={560} onNodeClick={setSelected} />
    </Suspense>
  );

  if (!isPanel) {
    const pendingCount = ((data.tasks || []).filter((t) => t.status === 'pending-approval')).length;
    const tabsDef = [
      ['overview', 'Overview'],
      ['graph', 'Impact graph'],
      ['tasks', pendingCount ? `Tasks (${pendingCount} awaiting approval)` : 'Tasks'],
      ['timeline', 'Timeline'],
      ['evidence', 'Evidence'],
    ];
    const gotoTasks = () => {
      setWsTab('tasks');
      setTimeout(() => {
        const el = document.getElementById('sg-tasks');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    };
    return (
      <div style={{ minHeight: '100vh', fontFamily: 'system-ui, sans-serif', color: palette.text, background: palette.sunken }}>
        {header}
        <div style={{ background: palette.canvas, borderBottom: `1px solid ${palette.border}`, padding: '0 20px' }} role="tablist" aria-label="Incident workspace sections">
          {tabsDef.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={wsTab === id}
              onClick={() => setWsTab(id)}
              style={{
                border: 'none',
                background: 'none',
                padding: '10px 4px',
                marginRight: 20,
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: wsTab === id ? 700 : 400,
                color: wsTab === id ? palette.brand : palette.subtle,
                borderBottom: wsTab === id ? `2px solid ${palette.brand}` : '2px solid transparent',
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {banner ? (
          <div style={{ padding: '12px 16px 0' }}>
            <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />
          </div>
        ) : null}

        {wsTab === 'overview' ? (
          <div style={{ padding: '12px 16px 16px' }}>
            <Briefing briefing={data.briefing} demo={data.demo} onReviewTasks={gotoTasks} />
            <div style={{ ...card, borderRadius: 8, marginTop: 12 }}>
              <Section title="Incident details" compact><IncidentSummary data={data} /></Section>
            </div>
          </div>
        ) : null}

        {wsTab === 'graph' ? (
          <div style={{ padding: '12px 16px 16px' }}>
            <div style={{ ...card, borderRadius: 8, padding: 12 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 14 }}>Incident impact graph</strong>
                <span style={{ fontSize: 12, color: palette.subtle }}>
                  {issueKey} · Upstream and downstream dependencies. Click a node for its health, provenance, basis and freshness; colour = that service&apos;s own signal.
                </span>
                <span style={{ marginLeft: 'auto' }}>{graphStatusLine}</span>
              </div>
              {toolbar}
              {workspaceBody}
              <div style={{ fontSize: 12, color: palette.subtle, marginTop: 8 }}>
                Where dependency information is unavailable, services are shown as unknown impact — never assumed unaffected or affected.
              </div>
            </div>
          </div>
        ) : null}

        {wsTab === 'tasks' ? (
          <div id="sg-tasks" style={{ scrollMarginTop: 12, padding: '12px 16px 16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 12, alignItems: 'start' }}>
            <div style={{ ...card, borderRadius: 8 }}>
              <Section title="Follow-up tasks" compact>
                <TaskPlan tasks={data.tasks} onApprove={approveTask} onRepropose={reproposeTask} incidentState={incident.state} />
              </Section>
            </div>
            <div style={{ ...card, borderRadius: 8 }}>
              <Section title="Ad-hoc remediation" compact>
                <Approvals
                  issueKey={issueKey}
                  proposal={proposal}
                  setProposal={setProposal}
                  onNotify={notify}
                  onExecuted={reload}
                  existingRemediation={data.remediation}
                  incidentState={incident && incident.state}
                />
              </Section>
            </div>
          </div>
        ) : null}

        {wsTab === 'timeline' ? (
          <div style={{ padding: '12px 16px 16px' }}>
            <div style={{ ...card, borderRadius: 8 }}>
              <Section title="Timeline" compact>
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                  {((data.briefing && data.briefing.timeline) || []).map((t) => (
                    <div key={t.label} style={{ display: 'flex', gap: 12, padding: '4px 0', borderBottom: `1px solid ${palette.border}` }}>
                      <strong style={{ minWidth: 140 }}>{t.label}</strong>
                      <span>{fmtDate(t.at)}</span>
                    </div>
                  ))}
                  {!(data.briefing && data.briefing.timeline || []).length ? <div style={{ color: palette.subtle }}>—</div> : null}
                </div>
              </Section>
              <Section title="Recorded observations" compact>
                {(observations || []).length ? (
                  (observations || []).slice(0, 20).map((obs) => (
                    <div key={obs.id} style={{ fontSize: 13, padding: '6px 0', borderBottom: `1px solid ${palette.border}` }}>
                      <strong>{obs.kind}</strong> <span style={{ color: palette.subtle }}>{fmtDate(obs.observedAt || obs.fetchedAt)}</span>
                      <div>{obs.summary}</div>
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: 13, color: palette.subtle }}>No typed observations recorded for this incident.</div>
                )}
              </Section>
            </div>
          </div>
        ) : null}

        {wsTab === 'evidence' ? (
          <div style={{ padding: '12px 16px 16px' }}>
            <div style={{ ...card, borderRadius: 8 }}>
              <Section title="Evidence — why we believe this" compact><EvidenceList evidence={evidence} observations={observations} /></Section>
            </div>
          </div>
        ) : null}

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
              <Suspense fallback={graphFallback(320)}>
                <GraphCanvas nodes={nodes} edges={edges} height={320} onNodeClick={setSelected} showFit={false} />
              </Suspense>
            )}
          </Section>
          <div id="sg-tasks" style={{ scrollMarginTop: 12 }}>
            <Section title="Follow-up tasks">
              <TaskPlan tasks={data.tasks} onApprove={approveTask} onRepropose={reproposeTask} incidentState={incident.state} />
            </Section>
          </div>
          <DetailsDrawer node={selected} observations={observations} onClose={() => setSelected(null)} />
        </>
      ) : null}
    </div>
  );
}
