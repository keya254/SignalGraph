import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  LinkButton,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const Kpi = ({ label, value }) => (
  <Stack space="space.0">
    <Text>{label}</Text>
    <Heading size="medium">{String(value ?? 0)}</Heading>
  </Stack>
);

const emptyMapping = {
  externalId: '',
  environment: 'production',
  sourceId: '',
  projectKey: '',
  issueTypeId: '',
  ownerAccountId: '',
  teamRef: '',
  runbookPageId: '',
  criticality: '',
};

// ---------------------------------------------------------------------------
// Operations overview + supporting tabs.
//
// Presentation follows the professional incident-intelligence redesign:
// an executive header, four KPI tiles, a fleet-health summary derived from
// each asset's own latest incident, and compact priority-ordered incident
// cards that link into the dedicated incident workspace. Full explanations
// live in the workspace, not on this landing page. Every number shown here
// is derived from recorded incidents/assets/tasks — unmeasured metrics are
// labelled as such rather than estimated.
const tileProps = {
  backgroundColor: 'color.background.neutral.subtle',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  padding: 'space.200',
};

const KpiTile = ({ label, value, sub, lozenge }) => (
  <Box {...tileProps}>
    <Stack space="space.050">
      <Text>{label}</Text>
      <Heading size="medium">{String(value)}</Heading>
      {lozenge || (sub ? <Text>{sub}</Text> : null)}
    </Stack>
  </Box>
);

const friendlyState = (state) => {
  if (!state) return 'Investigating';
  if (state === 'open') return 'Investigating';
  return String(state).charAt(0).toUpperCase() + String(state).slice(1);
};

const stateAppearance = (state) => {
  if (state === 'recovered' || state === 'resolved' || state === 'closed') return 'success';
  if (state === 'needs-owner' || state === 'unowned') return 'moved';
  return 'inprogress';
};

const priorityLozenge = (label) => {
  if (!label) return null;
  const appearance = label === 'Critical' || label === 'High' ? 'danger' : label === 'Medium' ? 'warning' : 'default';
  return <Lozenge appearance={appearance}>{label}</Lozenge>;
};

const impactLine = (inc) => {
  if (inc.impact) {
    return `${inc.impact.campaigns} campaign${inc.impact.campaigns === 1 ? '' : 's'} affected · ${inc.impact.plays} scheduled plays`;
  }
  const affected = inc.affected || {};
  if (affected.alsoSignalling && affected.alsoSignalling.length) {
    return `${affected.alsoSignalling.length} downstream service${affected.alsoSignalling.length === 1 ? '' : 's'} also signalling`;
  }
  if (inc.problem && inc.problem.observationSummary) return inc.problem.observationSummary;
  return inc.assetId ? `${inc.assetId} — see incident for business impact` : 'See incident for business impact';
};

const ownerLine = (inc) => {
  const owner = inc.owner || {};
  if (owner.name) return owner.name;
  if (owner.teamRef) return owner.teamRef;
  return 'No owner mapped — triage';
};

function useOperations() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await invoke('getOperationsOverview'));
    } catch (e) {
      setError(String(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, load };
}

const Operations = () => {
  const { data: dash, error, load } = useOperations();
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [simMsg, setSimMsg] = useState(null);

  const runDiag = async () => {
    setLoading(true);
    try {
      setResults(await invoke('runDiagnostics'));
    } catch (e) {
      setResults({ error: String(e) });
    } finally {
      setLoading(false);
    }
  };

  const simulateScenario = async (scenario) => {
    setLoading(true);
    try {
      const r = await invoke('simulateEvent', { scenario });
      setSimMsg(`${scenario}: ${JSON.stringify(r).slice(0, 240)}`);
      await load();
    } catch (e) {
      setSimMsg(`Error: ${e}`);
    } finally {
      setLoading(false);
    }
  };

  const seedDemo = async () => {
    setLoading(true);
    try {
      const r = await invoke('seedSmartAdDemo');
      setSimMsg(`SmartAd demo ready (${r.assets.length} assets: 20 Nairobi screens + campaign app + playout scheduler, project ${r.projectKey}).`);
      await load();
    } catch (e) {
      setSimMsg(`Error: ${e}`);
    } finally {
      setLoading(false);
    }
  };

  const counts = (dash && dash.counts) || {};
  const incidents = (dash && dash.active) || [];
  const fleet = (dash && dash.fleet) || null;
  const fleetCounts = (fleet && fleet.counts) || null;
  const impact = (dash && dash.businessImpact) || null;
  const monitoring = (dash && dash.monitoring) || null;
  const recovered = (dash && dash.recovered) || [];

  return (
    <Stack space="space.300">
      <Inline spread alignBlock="center">
        <Stack space="space.050">
          <Heading size="large">SignalGraph</Heading>
          <Text>Incident intelligence &amp; operations — from operational signals to coordinated action.</Text>
        </Stack>
        <Inline space="space.100" alignBlock="center">
          {monitoring && monitoring.enabledSources > 0 ? (
            <Lozenge appearance="success">Monitoring connected · {monitoring.enabledSources} source{monitoring.enabledSources === 1 ? '' : 's'}</Lozenge>
          ) : monitoring ? (
            <Lozenge appearance="moved">No monitoring source configured</Lozenge>
          ) : null}
          <Button onClick={load}>Refresh</Button>
        </Inline>
      </Inline>

      {error ? (
        <SectionMessage appearance="error" title="Could not load the operations overview">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      <Inline space="space.200" shouldWrap>
        <KpiTile
          label="Active incidents"
          value={counts.activeIncidents ?? 0}
          lozenge={
            counts.highPriorityActive ? (
              <Lozenge appearance="danger">{counts.highPriorityActive} high priority</Lozenge>
            ) : (
              <Text>No high-priority incidents</Text>
            )
          }
        />
        <KpiTile
          label="Monitored assets"
          value={fleetCounts ? fleetCounts.total : '—'}
          sub={fleetCounts ? `${fleetCounts.withActiveIncident} with an active incident` : 'No asset mappings yet'}
        />
        <KpiTile
          label="Affected campaigns"
          value={impact && impact.hasData ? impact.campaignsAffected : '—'}
          sub={impact && impact.hasData ? `${impact.scheduledPlays} scheduled plays at risk` : 'No quantified impact recorded'}
        />
        <KpiTile
          label="Pending approvals"
          value={counts.awaitingApproval ?? 0}
          lozenge={
            counts.awaitingApproval ? (
              <Lozenge appearance="warning">Requires human action</Lozenge>
            ) : (
              <Text>Nothing waiting on you</Text>
            )
          }
        />
      </Inline>

      {fleetCounts && fleetCounts.total > 0 ? (
        <Stack space="space.100">
          <Heading size="small">Infrastructure health</Heading>
          <Inline space="space.200" shouldWrap>
            <Lozenge appearance="danger">{fleetCounts.down} offline</Lozenge>
            <Lozenge appearance="warning">{fleetCounts.degraded} degraded</Lozenge>
            <Lozenge appearance="success">{fleetCounts.working} working</Lozenge>
            <Lozenge>{fleetCounts.unknown} no signal yet — unknown</Lozenge>
          </Inline>
          <Text>
            Derived from each asset&apos;s own latest incident or healthy heartbeat (active heartbeat incident = offline,
            other active incident = degraded, fresh recovery/healthy signal = working). Assets that have never sent a
            signal (or whose last signal is over 24h old) stay unknown — that is honest, not healthy; connect real
            monitoring heartbeats, or use the demo healthy-fleet report below, to bring them green. See Monitored
            assets for the per-asset view.
          </Text>
        </Stack>
      ) : null}

      <Stack space="space.100">
        <Inline spread alignBlock="center">
          <Heading size="medium">Active incidents</Heading>
          <Text>Priority: highest first</Text>
        </Inline>
        {incidents.length === 0 ? (
          <EmptyState
            header="No active incidents"
            description="SignalGraph is monitoring in the background. New signed signals will appear here as compact incident cards — open one for its briefing, business impact and recommended response."
          />
        ) : (
          incidents.map((inc) => {
            const progress = inc.taskProgress || { created: 0, total: 0, pendingApproval: 0 };
            return (
              <Box key={inc.key} {...tileProps}>
                <Stack space="space.100">
                  <Inline spread alignBlock="center">
                    <Text>{inc.key} · {inc.category || 'Service'} · {inc.assetId || ''}</Text>
                    {priorityLozenge(inc.priorityLabel)}
                  </Inline>
                  <Heading size="small">{inc.headline}</Heading>
                  <Text>{impactLine(inc)}</Text>
                  <Inline spread alignBlock="center">
                    <Text>{ownerLine(inc)}</Text>
                    <Lozenge appearance={stateAppearance(inc.state)}>{friendlyState(inc.state)}</Lozenge>
                  </Inline>
                  {progress.total > 0 ? (
                    <Stack space="space.050">
                      <ProgressBar value={progress.total ? progress.created / progress.total : 0} ariaLabel={`${progress.created} of ${progress.total} tasks created`} />
                      <Text>{progress.created}/{progress.total} tasks created</Text>
                    </Stack>
                  ) : (
                    <Text>No follow-up tasks yet</Text>
                  )}
                  <Inline spread alignBlock="center">
                    {progress.pendingApproval > 0 ? (
                      <Lozenge appearance="warning">Approval required</Lozenge>
                    ) : (
                      <Text>{inc.verificationReopens > 0 ? `Reopened ${inc.verificationReopens}× — verify recovery before finishing` : ''}</Text>
                    )}
                    <LinkButton href={`/browse/${inc.key}`}>View incident</LinkButton>
                  </Inline>
                </Stack>
              </Box>
            );
          })
        )}
      </Stack>

      {recovered.length ? (
        <Stack space="space.050">
          <Heading size="small">Recently recovered</Heading>
          {recovered.map((inc) => (
            <Text key={inc.key}>{inc.key} — {inc.assetId} · {inc.summary || 'recovered'}</Text>
          ))}
        </Stack>
      ) : null}

      <Stack space="space.100">
        <Heading size="small">Demo simulator</Heading>
        <Text>
          Synthetic demo controls (SmartAd Media, Nairobi screens). Each group is sorted by asset: simulate
          the failure, then resolve it with the matching recovery — every incident type has both. These send
          signed events through the real intake pipeline; they are for evaluation, not the production workflow.
        </Text>
        {[
          {
            label: 'Screens (monitoring hardware)',
            buttons: [
              ['2 screens down (CBD + Airport Rd)', 'smartad-screens-down', 'primary'],
              ['Recover both screens', 'smartad-screens-down-recovery', 'default'],
              ['Simulate healthy fleet report', 'smartad-screens-healthy', 'default'],
            ],
          },
          {
            label: 'Campaign app',
            buttons: [
              ['Campaign app errors', 'smartad-campaign-app-error', 'primary'],
              ['Recover campaign app', 'smartad-campaign-app-error-recovery', 'default'],
            ],
          },
          {
            label: 'Campaign review queue',
            buttons: [
              ['Review backlog', 'smartad-review-backlog', 'primary'],
              ['Recover review queue', 'smartad-review-backlog-recovery', 'default'],
            ],
          },
          {
            label: 'Playout scheduler',
            buttons: [
              ['Playout scheduler errors', 'smartad-scheduler-error', 'primary'],
              ['Recover playout scheduler', 'smartad-scheduler-error-recovery', 'default'],
            ],
          },
          {
            label: 'Generic API demo',
            buttons: [
              ['Send outage event', 'outage', 'primary'],
              ['Send 5 duplicate observations', 'duplicates', 'default'],
              ['Send recovery', 'recovery', 'default'],
            ],
          },
        ].map((group) => (
          <Stack key={group.label} space="space.050">
            <Text>{group.label}</Text>
            <Inline space="space.100" shouldWrap>
              {group.buttons.map(([label, scenario, appearance]) => (
                <Button key={scenario} appearance={appearance} onClick={() => simulateScenario(scenario)} isDisabled={loading}>
                  {label}
                </Button>
              ))}
            </Inline>
          </Stack>
        ))}
        <Inline space="space.100" shouldWrap>
          <Button onClick={seedDemo} isDisabled={loading}>
            Load demo mappings
          </Button>
          <Button onClick={runDiag} isDisabled={loading}>
            {loading ? 'Running…' : 'Run integration diagnostics'}
          </Button>
        </Inline>
        {simMsg ? <Text>{simMsg}</Text> : null}
        {results ? <CodeBlock language="json" text={JSON.stringify(results, null, 2)} /> : null}
      </Stack>
    </Stack>
  );
};

const IncidentsTab = () => {
  const [dash, setDash] = useState(null);
  useEffect(() => {
    invoke('getDashboard')
      .then(setDash)
      .catch((e) => setDash({ error: String(e) }));
  }, []);
  if (!dash) return <Text>Loading incidents…</Text>;
  if (dash.error) {
    return (
      <SectionMessage appearance="error" title="Could not load incidents">
        <Text>{dash.error}</Text>
      </SectionMessage>
    );
  }
  const incidents = dash.incidents || [];
  const rank = (s) => ({ critical: 0, high: 1, medium: 2, low: 3 }[String(s || '').toLowerCase()] ?? 4);
  const sorted = incidents.slice().sort((a, b) => rank(a.severity) - rank(b.severity));
  return (
    <Stack space="space.200">
      <Heading size="medium">Incidents</Heading>
      <Text>Active, resolved and historical incidents recorded by SignalGraph, highest priority first. Open an incident for its workspace.</Text>
      {sorted.length === 0 ? (
        <EmptyState header="No incidents recorded" description="Send a signed event from your monitoring tool to create the first incident." />
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'key', content: 'Incident' },
              { key: 'asset', content: 'Service / asset' },
              { key: 'signal', content: 'Signal' },
              { key: 'state', content: 'State' },
              { key: 'severity', content: 'Priority' },
              { key: 'lastSeen', content: 'Last seen' },
            ],
          }}
          rows={sorted.map((incident) => ({
            key: incident.key,
            cells: [
              { key: 'key', content: <LinkButton href={`/browse/${incident.key}`}>{incident.key}</LinkButton> },
              { key: 'asset', content: incident.assetId || '—' },
              { key: 'signal', content: incident.signalType || '—' },
              { key: 'state', content: <Lozenge appearance={stateAppearance(incident.state)}>{friendlyState(incident.state)}</Lozenge> },
              { key: 'severity', content: priorityLozenge(incident.severity) || incident.severity || '—' },
              { key: 'lastSeen', content: incident.lastSeen || '—' },
            ],
          }))}
        />
      )}
    </Stack>
  );
};

const assetStatusLozenge = (asset) => {
  if (asset.status === 'down') return <Lozenge appearance="danger">{asset.statusLabel}</Lozenge>;
  if (asset.status === 'degraded') return <Lozenge appearance="warning">{asset.statusLabel}</Lozenge>;
  if (asset.status === 'working') return <Lozenge appearance="success">{asset.statusLabel}</Lozenge>;
  return <Lozenge>{asset.statusLabel}</Lozenge>;
};

const AssetsTab = () => {
  const { data } = useOperations();
  const [search, setSearch] = useState('');
  const assets = ((data && data.fleet && data.fleet.assets) || []).filter((a) =>
    !search.trim() || `${a.externalId} ${a.type} ${a.teamRef || ''} ${a.location || ''}`.toLowerCase().includes(search.trim().toLowerCase())
  );
  return (
    <Stack space="space.200">
      <Heading size="medium">Monitored assets</Heading>
      <Text>
        Central inventory of mapped assets, regardless of which tool reports them. Status is derived from each
        asset&apos;s own latest incident; &ldquo;no signal yet&rdquo; is unknown, not healthy. Owners are configured per
        asset in Integrations → Service mappings.
      </Text>
      <Textfield name="assetSearch" placeholder="Search assets…" value={search} onChange={(e) => setSearch(e && e.target ? e.target.value : '')} />
      {!data ? (
        <Text>Loading assets…</Text>
      ) : assets.length === 0 ? (
        <EmptyState header="No assets match" description="Map a service in Integrations so its signals route to the right project, owner and runbook." />
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'asset', content: 'Asset' },
              { key: 'type', content: 'Type' },
              { key: 'env', content: 'Environment' },
              { key: 'team', content: 'Team' },
              { key: 'project', content: 'Jira project' },
              { key: 'status', content: 'Status' },
              { key: 'incident', content: 'Incident' },
            ],
          }}
          rows={assets.map((asset) => ({
            key: asset.externalId,
            cells: [
              {
                key: 'asset',
                content: (
                  <Stack space="space.050">
                    <Text>{asset.externalId}{asset.location ? ` — ${asset.location}` : ''}</Text>
                    <Text>{[asset.projectKey, asset.criticality ? `${asset.criticality} criticality` : null, asset.demo ? 'demo data' : null].filter(Boolean).join(' · ')}</Text>
                  </Stack>
                ),
              },
              { key: 'type', content: asset.type },
              { key: 'env', content: asset.environment || '—' },
              { key: 'team', content: asset.teamRef || '—' },
              { key: 'project', content: asset.projectKey || 'triage' },
              { key: 'status', content: assetStatusLozenge(asset) },
              {
                key: 'incident',
                content: asset.incidentKey ? <LinkButton href={`/browse/${asset.incidentKey}`}>{asset.incidentKey}</LinkButton> : '—',
              },
            ],
          }))}
        />
      )}
    </Stack>
  );
};

const DependencyTab = () => {
  const { data } = useOperations();
  const active = (data && data.active) || [];
  const group = (label, items, emptyText) => (
    <Stack space="space.050">
      <Text>{label} ({items.length})</Text>
      <Text>{items.length ? items.map((s) => (s.incidentKey ? `${s.label} (${s.incidentKey})` : s.label)).join(', ') : emptyText}</Text>
    </Stack>
  );
  return (
    <Stack space="space.200">
      <Heading size="medium">Dependency graph</Heading>
      <Text>
        Configured relationships between technical and business resources, assessed per service from its own
        signal. The interactive graph — with per-node provenance and evidence — lives in each incident workspace:
        open the Jira incident and choose SignalGraph Explorer → Open full incident.
      </Text>
      {!data ? (
        <Text>Loading dependencies…</Text>
      ) : active.length === 0 ? (
        <EmptyState header="No active incidents" description="When an incident is active, its downstream services and their evidence-based status appear here." />
      ) : (
        active.map((inc) => {
          const affected = inc.affected || {};
          return (
            <Box key={inc.key} {...tileProps}>
              <Stack space="space.100">
                <Inline spread alignBlock="center">
                  <Heading size="small">{inc.key} — {inc.headline}</Heading>
                  <LinkButton href={`/browse/${inc.key}`}>View incident</LinkButton>
                </Inline>
                {group('Directly affected', [{ label: (affected.direct && affected.direct.label) || inc.assetId || inc.key }], '—')}
                {group('Also signalling (own signal)', affected.alsoSignalling || [], 'None — no downstream service has its own open signal')}
                {group('Working (own recovery signal)', affected.working || [], 'None recorded')}
                {group('Unknown impact — dependency only, no signal yet', affected.noSignal || [], 'No downstream services mapped')}
              </Stack>
            </Box>
          );
        })
      )}
    </Stack>
  );
};

// Mirrors monitoringPolicy() in src/lib/dashboardView.mjs (unit-tested there);
// duplicated here because the UI Kit bundle must not import outside its resource.
const formatWindow = (seconds) => {
  if (seconds < 60) return `${seconds} sec`;
  return seconds % 60 === 0 ? `${seconds / 60} min` : `${(seconds / 60).toFixed(1).replace(/\.0$/, '')} min`;
};

const INTEGRATIONS = [
  { name: 'Grafana', detail: 'Alert notifications via webhook (HMAC-signed)', status: 'Available now', appearance: 'success' },
  { name: 'Prometheus Alertmanager', detail: 'Alertmanager events via webhook (HTTP Bearer/basic auth)', status: 'Available now', appearance: 'success' },
  { name: 'Custom webhook / REST API', detail: 'Signed SignalGraph events (X-SG-* HMAC contract) from your backend or hardware forwarder', status: 'Available now', appearance: 'success' },
  { name: 'Optional self-hosted gateway', detail: 'Docker gateway for HTTP health, dependency versions and hygiene probes inside your network', status: 'Available now', appearance: 'success' },
  { name: 'Uptime Kuma', detail: 'Availability events', status: 'Planned — notification path being validated', appearance: 'default' },
  { name: 'GitHub Actions / Dependabot', detail: 'CI and security events', status: 'Planned', appearance: 'default' },
  { name: 'Sentry', detail: 'Application errors', status: 'Planned', appearance: 'default' },
  { name: 'Datadog', detail: 'Infrastructure alerts', status: 'Planned — not yet supported', appearance: 'default' },
  { name: 'AWS CloudWatch', detail: 'Cloud infrastructure events', status: 'Planned — not yet supported', appearance: 'default' },
  { name: 'MQTT / IoT broker', detail: 'Device heartbeat and telemetry — forward via signed webhook or the gateway today', status: 'Planned', appearance: 'default' },
];

const IntegrationsCatalog = () => {
  const [interval, setInterval] = useState(60);
  const [missed, setMissed] = useState(3);
  const [healthy, setHealthy] = useState(2);
  const choice = (label, selected, onClick) => (
    <Button key={label} appearance={selected ? 'primary' : 'default'} onClick={onClick}>{label}</Button>
  );
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="medium">Monitoring integrations</Heading>
        <Text>
          SignalGraph is the intelligence and response layer above your existing monitoring — you do not need to
          replace Grafana, Prometheus or other tools. Connect each tool once, map its services to owners and
          runbooks below, and SignalGraph turns its alerts into contextual Jira incidents.
        </Text>
      </Stack>
      <Inline space="space.200" shouldWrap>
        {INTEGRATIONS.map((item) => (
          <Box key={item.name} {...tileProps}>
            <Stack space="space.100">
              <Heading size="small">{item.name}</Heading>
              <Text>{item.detail}</Text>
              <Lozenge appearance={item.appearance}>{item.status}</Lozenge>
            </Stack>
          </Box>
        ))}
      </Inline>
      <Text>
        Only integrations marked &ldquo;Available now&rdquo; have a working connector. Planned integrations are shown for
        transparency and cannot be configured until their vendor payload and authentication are validated — SignalGraph
        never asks you to paste a payload format it cannot yet verify.
      </Text>

      <Stack space="space.100">
        <Heading size="small">Heartbeat watchdog — why silence needs a policy</Heading>
        <Text>
          Receiving webhooks alone is not continuous monitoring: a device that loses connectivity cannot send its own
          failure notification. Hardware should report a heartbeat on a schedule, and a watchdog (your monitor, the
          optional gateway, or your own forwarder) should raise a signed open event after a configurable number of
          missed heartbeats — and a recovered event after healthy signals resume. The simulator below illustrates
          that policy maths; SignalGraph itself confirms incidents from signed open/recovered events, never from
          silence alone.
        </Text>
        <Text>Expected heartbeat interval</Text>
        <Inline space="space.100">
          {choice('30 sec', interval === 30, () => setInterval(30))}
          {choice('60 sec', interval === 60, () => setInterval(60))}
          {choice('5 min', interval === 300, () => setInterval(300))}
        </Inline>
        <Text>Consecutive missed heartbeats before suspected failure: {missed}</Text>
        <Inline space="space.100">
          {[2, 3, 5].map((n) => choice(`${n} missed`, missed === n, () => setMissed(n)))}
        </Inline>
        <Text>Healthy signals required for recovery: {healthy}</Text>
        <Inline space="space.100">
          {[1, 2, 3].map((n) => choice(`${n} healthy`, healthy === n, () => setHealthy(n)))}
        </Inline>
        <Inline space="space.200" shouldWrap>
          <KpiTile label="Failure detection threshold" value={formatWindow(interval * missed)} sub="Nominal policy window" />
          <KpiTile label="Recovery observation window" value={formatWindow(interval * healthy)} sub="Nominal policy window" />
        </Inline>
        <Text>Nominal windows exclude network delays and monitor scheduling latency. Duplicate suppression, stale-event rejection and flapping safeguards apply on top of this policy.</Text>
      </Stack>
    </Stack>
  );
};

const ReportsTab = () => {
  const { data } = useOperations();
  if (!data) return <Text>Loading report…</Text>;
  const reports = data.reports || {};
  const counts = data.counts || {};
  const categories = reports.byCategory || [];
  const maxCategory = Math.max(1, ...categories.map((c) => c.count));
  return (
    <Stack space="space.300">
      <Heading size="medium">Reports</Heading>
      <Text>Reliability and incident-response metrics calculated from recorded SignalGraph incidents — nothing here is estimated.</Text>
      <Inline space="space.200" shouldWrap>
        <KpiTile label="Incidents resolved" value={reports.resolvedCount ?? 0} sub={`${counts.totalIncidents ?? 0} recorded in total`} />
        <KpiTile label="Active incidents" value={counts.activeIncidents ?? 0} sub={`${counts.highPriorityActive ?? 0} high priority`} />
        <KpiTile
          label="Mean time to resolve"
          value={reports.meanTimeToResolveMinutes != null ? `${reports.meanTimeToResolveMinutes} min` : '—'}
          sub={reports.meanTimeToResolveSample ? `Based on ${reports.meanTimeToResolveSample} recovered incident${reports.meanTimeToResolveSample === 1 ? '' : 's'} (first → latest signal)` : 'No recovered incidents recorded yet'}
        />
        <KpiTile label="SLA overdue now" value={reports.slaOverdue ?? 0} sub="Active incidents past their response target" />
        <KpiTile label="Duplicate observations suppressed" value={reports.duplicateObservationsSuppressed ?? 0} sub="Exact retries never double-counted" />
        <KpiTile label="Reopenings after premature Done" value={reports.reopenings ?? 0} sub="Monitoring verification caught an unconfirmed fix" />
      </Inline>
      {reports.availabilityNote ? (
        <SectionMessage appearance="info" title="Availability and detection time are not measured here">
          <Text>{reports.availabilityNote} Mean time to detect is likewise not derivable from incident records, so it is not shown as a number.</Text>
        </SectionMessage>
      ) : null}
      <Stack space="space.100">
        <Heading size="small">Incidents by category</Heading>
        {categories.map((c) => (
          <Stack key={c.category} space="space.050">
            <Inline spread>
              <Text>{c.category}</Text>
              <Text>{c.count}</Text>
            </Inline>
            <ProgressBar value={c.count / maxCategory} ariaLabel={`${c.category}: ${c.count} incidents`} />
          </Stack>
        ))}
        <Text>Category is derived deterministically from each incident&apos;s signal type and asset (for example, screen heartbeat signals count as Hardware).</Text>
      </Stack>
    </Stack>
  );
};

const field = (setValue) => (event) => setValue(event && event.target ? event.target.value : '');

// UI Kit Textfield has no `label` prop, so pair it with an explicit caption.
const Labeled = ({ label, ...props }) => (
  <Stack space="space.050">
    <Text>{label}</Text>
    <Textfield {...props} />
  </Stack>
);

// Show the provider webhook URL with the source query parameter filled in.
const withSource = (url, sourceId) => {
  if (!url) return '—';
  try {
    const parsed = new URL(url);
    if (sourceId) parsed.searchParams.set('source', sourceId);
    return parsed.toString();
  } catch {
    return url;
  }
};

const credentialHint = (provider, secret) => {
  if (provider === 'alertmanager') {
    return `Configure the Alertmanager webhook http_config.authorization with: Bearer ${secret}`;
  }
  if (provider === 'grafana') {
    return `Set the Grafana webhook HMAC secret to: ${secret}`;
  }
  return 'Use this secret with the SignalGraph X-SG-* wire contract below.';
};

const Admin = () => {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [revealed, setRevealed] = useState(null);
  const [newSourceId, setNewSourceId] = useState('');
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceProvider, setNewSourceProvider] = useState('generic');
  const [newSignatureHeader, setNewSignatureHeader] = useState('');
  const [newTimestampHeader, setNewTimestampHeader] = useState('');
  const [testSource, setTestSource] = useState('');
  const [testAsset, setTestAsset] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [mapping, setMapping] = useState(emptyMapping);

  const load = useCallback(async () => {
    try {
      setData(await invoke('getAdminData'));
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(String((e && e.message) || e));
    } finally {
      setBusy(false);
    }
  };

  const doCreate = () =>
    run(async () => {
      const r = await invoke('createSource', {
        sourceId: newSourceId,
        name: newSourceName,
        provider: newSourceProvider,
        signatureHeader: newSignatureHeader || undefined,
        timestampHeader: newTimestampHeader || undefined,
      });
      setRevealed({
        sourceId: r.source.sourceId,
        provider: r.source.provider,
        keyId: r.keyId,
        secret: r.secret,
      });
      setNewSourceId('');
      setNewSourceName('');
      await load();
    });

  const doRotate = (sourceId) =>
    run(async () => {
      const r = await invoke('rotateSource', { sourceId });
      setRevealed({
        sourceId: r.source.sourceId,
        provider: r.source.provider,
        keyId: r.keyId,
        secret: r.secret,
      });
      await load();
    });

  const doRevoke = (sourceId) =>
    run(async () => {
      await invoke('revokeSource', { sourceId });
      setNotice(`Revoked ${sourceId}. Senders using it will now be rejected.`);
      await load();
    });

  const doTest = () =>
    run(async () => {
      const r = await invoke('sendTestEvent', {
        sourceId: testSource || (data.sources[0] && data.sources[0].sourceId),
        assetId: testAsset || (data.mappings && data.mappings[0] && data.mappings[0].externalId) || 'payments-api-prod',
        environment: mapping.environment,
      });
      setTestResult(r);
      await load();
    });

  const doSaveMapping = () =>
    run(async () => {
      await invoke('saveMapping', mapping);
      setNotice(`Saved mapping for ${mapping.externalId}.`);
      setMapping(emptyMapping);
      await load();
    });

  const doDeleteMapping = (externalId) =>
    run(async () => {
      await invoke('deleteMapping', { externalId });
      setNotice(`Removed mapping for ${externalId}.`);
      await load();
    });

  const doBulkImport = () =>
    run(async () => {
      let parsed;
      try {
        parsed = JSON.parse(bulkText);
      } catch (e) {
        setError(`Invalid JSON: ${String((e && e.message) || e)}`);
        return;
      }
      const rows = Array.isArray(parsed) ? parsed : parsed && parsed.mappings;
      if (!Array.isArray(rows)) {
        setError('Expected a JSON array of mappings, or {"mappings": [...]}.');
        return;
      }
      if (rows.length > 100) {
        setError('Import is capped at 100 mappings per run — split the file and re-run.');
        return;
      }
      let ok = 0;
      const failures = [];
      for (const row of rows) {
        try {
          await invoke('saveMapping', row || {});
          ok += 1;
        } catch (e) {
          failures.push(`${(row && row.externalId) || '?'}: ${String((e && e.message) || e).slice(0, 120)}`);
        }
      }
      setNotice(
        `Imported ${ok} of ${rows.length} mappings.${failures.length ? ` Failures: ${failures.slice(0, 5).join(' | ')}` : ''}`
      );
      if (ok === rows.length) setBulkText('');
      await load();
    });

  const setMapField = (name) => (event) =>
    setMapping((prev) => ({ ...prev, [name]: event && event.target ? event.target.value : '' }));

  if (!data) return <Text>{error || 'Loading...'}</Text>;
  if (!data.isAdmin) {
    return (
      <SectionMessage appearance="warning" title="Administrator required">
        <Text>Source and mapping onboarding is restricted to Jira administrators.</Text>
      </SectionMessage>
    );
  }

  const sources = data.sources || [];
  const mappings = data.mappings || [];
  const intake = data.intake || {};
  const processing = data.processing || {};
  const pcounts = processing.counts || {};
  const stuck = processing.stuck || [];

  return (
    <Stack space="space.300">
      {error ? (
        <SectionMessage appearance="error" title="Action failed">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}
      {notice ? (
        <SectionMessage appearance="info" title="Done">
          <Text>{notice}</Text>
        </SectionMessage>
      ) : null}
      {revealed ? (
        <SectionMessage appearance="warning" title="Copy this source secret now — it is shown only once">
          <Stack space="space.100">
            <Text>Source: {revealed.sourceId}</Text>
            <Text>Provider: {revealed.provider || 'generic'}</Text>
            {revealed.keyId ? <Text>Key ID: {revealed.keyId}</Text> : null}
            <CodeBlock language="plaintext" text={revealed.secret} />
            <Text>{credentialHint(revealed.provider, revealed.secret)}</Text>
            <Inline>
              <Button onClick={() => setRevealed(null)}>I have stored it</Button>
            </Inline>
          </Stack>
        </SectionMessage>
      ) : null}

      <Heading size="medium">Sources</Heading>
      <Text>Create a source, then copy its secret into the sending monitor. The secret is never displayed again.</Text>
      <Inline space="space.200" alignBlock="end">
        <Labeled
          name="newSourceId"
          label="Source ID"
          placeholder="e.g. alertmanager-prod"
          value={newSourceId}
          onChange={field(setNewSourceId)}
        />
        <Labeled
          name="newSourceName"
          label="Display name"
          placeholder="Production Alertmanager"
          value={newSourceName}
          onChange={field(setNewSourceName)}
        />
        <Labeled
          name="newSourceProvider"
          label="Provider (generic / alertmanager / grafana)"
          value={newSourceProvider}
          onChange={field(setNewSourceProvider)}
        />
        {newSourceProvider === 'grafana' ? (
          <Labeled
            name="newSignatureHeader"
            label="HMAC header (optional)"
            placeholder="X-Grafana-Alerting-Signature"
            value={newSignatureHeader}
            onChange={field(setNewSignatureHeader)}
          />
        ) : null}
        {newSourceProvider === 'grafana' ? (
          <Labeled
            name="newTimestampHeader"
            label="Timestamp header (optional)"
            placeholder="e.g. X-Grafana-Timestamp"
            value={newTimestampHeader}
            onChange={field(setNewTimestampHeader)}
          />
        ) : null}
        <Button appearance="primary" onClick={doCreate} isDisabled={busy || !newSourceId}>
          Create source
        </Button>
      </Inline>

      {sources.length === 0 ? (
        <EmptyState header="No sources yet" description="Create a source to start accepting signed events." />
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'source', content: 'Source' },
              { key: 'provider', content: 'Provider' },
              { key: 'status', content: 'Status' },
              { key: 'lastReceived', content: 'Last received' },
              { key: 'lastStatus', content: 'Last status' },
              { key: 'accepted', content: 'Accepted' },
              { key: 'actions', content: 'Actions' },
            ],
          }}
          rows={sources.map((source) => ({
            key: source.sourceId,
            cells: [
              { key: 'source', content: source.name ? `${source.sourceId} (${source.name})` : source.sourceId },
              { key: 'provider', content: source.provider || 'generic' },
              {
                key: 'status',
                content: (
                  <Lozenge appearance={source.enabled ? 'success' : 'removed'}>
                    {source.enabled ? 'enabled' : 'revoked'}
                  </Lozenge>
                ),
              },
              { key: 'lastReceived', content: source.lastReceivedAt || '—' },
              { key: 'lastStatus', content: source.lastStatus || '—' },
              { key: 'accepted', content: String((source.delivery && source.delivery.accepted) || 0) },
              {
                key: 'actions',
                content: (
                  <Inline space="space.100">
                    <Button onClick={() => doRotate(source.sourceId)} isDisabled={busy}>
                      Rotate
                    </Button>
                    <Button onClick={() => doRevoke(source.sourceId)} isDisabled={busy || !source.enabled}>
                      Revoke
                    </Button>
                  </Inline>
                ),
              },
            ],
          }))}
        />
      )}

      <Heading size="medium">Processing health</Heading>
      <Text>
        Accepted events are processed inline and retried every 5 minutes. Events that keep failing are
        dead-lettered after {processing.maxAttempts || 5} attempts; a processing lease older than{' '}
        {processing.leaseMinutes || 5} minutes is reclaimable.
      </Text>
      <Inline space="space.200">
        <Kpi label="Accepted" value={pcounts.accepted} />
        <Kpi label="Processing" value={pcounts.processing} />
        <Kpi label="Processed" value={pcounts.processed} />
        <Kpi label="Failed" value={pcounts.failed} />
        <Kpi label="Dead-letter" value={pcounts.deadLetter} />
      </Inline>
      {stuck.length === 0 ? (
        <Text>No stuck or dead-lettered events.</Text>
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'kind', content: 'State' },
              { key: 'source', content: 'Source' },
              { key: 'event', content: 'Event' },
              { key: 'attempts', content: 'Attempts' },
              { key: 'received', content: 'Received' },
              { key: 'error', content: 'Last error' },
            ],
          }}
          rows={stuck.map((item) => ({
            key: `${item.kind}:${item.sourceId}:${item.eventId}`,
            cells: [
              {
                key: 'kind',
                content: (
                  <Lozenge appearance={item.kind === 'dead_letter' ? 'removed' : 'moved'}>
                    {item.kind}
                  </Lozenge>
                ),
              },
              { key: 'source', content: item.sourceId },
              { key: 'event', content: item.eventId },
              { key: 'attempts', content: String(item.attempts || 0) },
              { key: 'received', content: item.receivedAt || '—' },
              { key: 'error', content: item.lastError || '—' },
            ],
          }))}
        />
      )}

      <Heading size="medium">Intake endpoints</Heading>
      {intake.url ? (
        <Stack space="space.100">
          <Text>Generic signed event (X-SG-* contract)</Text>
          <CodeBlock language="text" text={intake.url} />
          <Text>{intake.providerGuides && intake.providerGuides.generic}</Text>
        </Stack>
      ) : (
        <Text>Could not resolve the intake URL{intake.error ? `: ${intake.error}` : '.'}</Text>
      )}
      {intake.providers && intake.providers.alertmanager ? (
        <Stack space="space.100">
          <Text>Prometheus Alertmanager webhook (append source id in the URL)</Text>
          <CodeBlock language="text" text={withSource(intake.providers.alertmanager.url, (sources[0] || {}).sourceId)} />
          <Text>
            {(intake.providerGuides && intake.providerGuides.alertmanager) ||
              'Use HTTP authorization with the source secret.'}
          </Text>
        </Stack>
      ) : null}
      {intake.providers && intake.providers.grafana ? (
        <Stack space="space.100">
          <Text>Grafana webhook contact point (append source id in the URL)</Text>
          <CodeBlock language="text" text={withSource(intake.providers.grafana.url, (sources[0] || {}).sourceId)} />
          <Text>
            {(intake.providerGuides && intake.providerGuides.grafana) ||
              'Enable HMAC signature with the source secret.'}
          </Text>
        </Stack>
      ) : null}

      <Heading size="small">Copy-ready integration snippets</Heading>
      <Text>
        Replace &lt;sourceId&gt; with your source ID and &lt;sourceSecret&gt; with the secret shown once when you created it.
        Create the source with the matching provider first, map your assets below, then send the signed test event.
      </Text>
      <Stack space="space.050">
        <Text>Prometheus Alertmanager — webhook receiver (Bearer auth)</Text>
        <CodeBlock
          language="yaml"
          text={[
            'route:',
            '  receiver: signalgraph',
            'receivers:',
            '  - name: signalgraph',
            '    webhook_configs:',
            `      - url: '${withSource(intake.providers && intake.providers.alertmanager ? intake.providers.alertmanager.url : '', '<sourceId>')}'`,
            '        http_config:',
            '          authorization:',
            '            type: Bearer',
            "            credentials: '<sourceSecret>'",
          ].join('\n')}
        />
      </Stack>
      <Stack space="space.050">
        <Text>Grafana — webhook contact point (HMAC signature)</Text>
        <Text>
          Create a webhook contact point with this URL, enable HMAC signature, and set the secret to your source secret
          (if you customized the signature/timestamp header names on the source, match them in Grafana too).
        </Text>
        <CodeBlock
          language="json"
          text={JSON.stringify(
            {
              name: 'SignalGraph',
              type: 'webhook',
              settings: {
                url: withSource(intake.providers && intake.providers.grafana ? intake.providers.grafana.url : '', '<sourceId>'),
                httpMethod: 'POST',
              },
            },
            null,
            2
          )}
        />
      </Stack>
      <Stack space="space.050">
        <Text>Generic signed event — Node.js signer (your backend, hardware forwarder, or CI)</Text>
        <CodeBlock
          language="javascript"
          text={[
            "const crypto = require('crypto');",
            "const SOURCE = '<sourceId>', KEY_ID = '<keyId>', SECRET_B64 = '<sourceSecret>';",
            `const INTAKE = '${intake.url || '<intake-url-from-above>'}';`,
            'const event = { signalType: \'screen_heartbeat\', assetId: \'my-screen-01\', environment: \'production\',',
            "  status: 'open', severity: 'high', deduplicationKey: 'my-screen-01:heartbeat',",
            "  summary: 'Player heartbeat missing for 10 minutes', evidence: { health: 'down' } };",
            'const body = JSON.stringify(event);',
            'const ts = String(Math.floor(Date.now() / 1000));',
            'const eventId = `evt-${Date.now()}`;',
            "const prefix = `v1\\nPOST\\n${SOURCE}\\n${eventId}\\n${KEY_ID}\\n${ts}\\n`;",
            "const sig = crypto.createHmac('sha256', Buffer.from(SECRET_B64, 'base64')).update(prefix + body).digest('hex');",
            "fetch(INTAKE, { method: 'POST', headers: { 'Content-Type': 'application/json',",
            "  'X-SG-Source': SOURCE, 'X-SG-Event': eventId, 'X-SG-Key-Id': KEY_ID,",
            "  'X-SG-Timestamp': ts, 'X-SG-Signature': sig }, body });",
          ].join('\n')}
        />
        <Text>Send status: 'open' when it breaks and status: 'recovered' (same deduplicationKey) when it recovers again.</Text>
      </Stack>
      <Stack space="space.050">
        <Text>Optional self-hosted gateway (Docker, probes your private network)</Text>
        <CodeBlock
          language="yaml"
          text={[
            'services:',
            '  gateway:',
            '    environment:',
            '      - SG_CONFIG_PATH=/app/config/monitors.json',
            '      - SG_DATA_DIR=/app/data',
            "    # Copy external/gateway/config/monitors.example.json to monitors.json,",
            '    # set each monitor assetId/url, and add your source id/secret + intake URL per the gateway README.',
          ].join('\n')}
        />
      </Stack>

      <Heading size="small">Send a signed test event</Heading>
      <Inline space="space.200" alignBlock="end">
        <Labeled
          name="testSource"
          label="Source ID"
          placeholder={sources[0] ? sources[0].sourceId : 'source id'}
          value={testSource}
          onChange={field(setTestSource)}
        />
        <Labeled
          name="testAsset"
          label="Service / asset ID"
          value={testAsset}
          onChange={field(setTestAsset)}
        />
        <Button onClick={doTest} isDisabled={busy || (!testSource && sources.length === 0)}>
          Send signed test event
        </Button>
      </Inline>
      {testResult ? <CodeBlock language="json" text={JSON.stringify(testResult, null, 2)} /> : null}

      <Heading size="small">Wire contract</Heading>
      <Text>Sign the canonical prefix plus the exact UTF-8 body with HMAC-SHA256 using the base64-decoded secret.</Text>
      <CodeBlock language="json" text={JSON.stringify(intake.contract, null, 2)} />

      <Heading size="medium">Service mappings</Heading>
      <Text>Map an asset to its environment, Jira project/issue type, owner, team and runbook. Unmapped assets go to triage.</Text>
      <Inline space="space.200" alignBlock="end">
        <Labeled name="mExternalId" label="Service / asset ID" value={mapping.externalId} onChange={setMapField('externalId')} />
        <Labeled name="mEnvironment" label="Environment" value={mapping.environment} onChange={setMapField('environment')} />
        <Labeled name="mSourceId" label="Source ID (optional)" value={mapping.sourceId} onChange={setMapField('sourceId')} />
        <Labeled name="mProjectKey" label="Jira project key" value={mapping.projectKey} onChange={setMapField('projectKey')} />
        <Labeled name="mIssueType" label="Issue type ID (optional)" value={mapping.issueTypeId} onChange={setMapField('issueTypeId')} />
        <Labeled name="mOwner" label="Owner account ID (optional)" value={mapping.ownerAccountId} onChange={setMapField('ownerAccountId')} />
        <Labeled name="mTeam" label="Team (optional)" value={mapping.teamRef} onChange={setMapField('teamRef')} />
        <Labeled name="mRunbook" label="Confluence runbook page ID (optional)" value={mapping.runbookPageId} onChange={setMapField('runbookPageId')} />
        <Labeled name="mCriticality" label="Criticality (optional)" placeholder="low / medium / high / critical" value={mapping.criticality} onChange={setMapField('criticality')} />
        <Button appearance="primary" onClick={doSaveMapping} isDisabled={busy || !mapping.externalId}>
          Save mapping
        </Button>
      </Inline>

      <Stack space="space.100">
        <Heading size="small">Bulk import mappings (JSON)</Heading>
        <Text>
          Onboarding a fleet? Paste a JSON array (max 100) — each row is validated and saved individually; failures are
          reported per asset instead of rolling back the rest.
        </Text>
        <CodeBlock
          language="json"
          text={JSON.stringify(
            [
              {
                externalId: 'payments-api-prod',
                environment: 'production',
                sourceId: '<sourceId>',
                projectKey: 'OPS',
                teamRef: 'Payments Operations',
                runbookPageId: '12345',
                criticality: 'high',
              },
            ],
            null,
            2
          )}
        />
        <TextArea name="bulkMappings" value={bulkText} onChange={field(setBulkText)} />
        <Inline space="space.100">
          <Button onClick={doBulkImport} isDisabled={busy || !bulkText.trim()}>
            Import mappings
          </Button>
        </Inline>
      </Stack>

      {mappings.length === 0 ? (
        <EmptyState header="No mappings yet" description="Add a service mapping so incidents route to the right project and owner." />
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'asset', content: 'Service' },
              { key: 'env', content: 'Environment' },
              { key: 'source', content: 'Source' },
              { key: 'project', content: 'Project' },
              { key: 'owner', content: 'Owner' },
              { key: 'team', content: 'Team' },
              { key: 'runbook', content: 'Runbook' },
              { key: 'actions', content: 'Actions' },
            ],
          }}
          rows={mappings.map((asset) => ({
            key: asset.externalId,
            cells: [
              { key: 'asset', content: asset.externalId },
              { key: 'env', content: asset.environment || '—' },
              { key: 'source', content: asset.sourceId || '—' },
              { key: 'project', content: asset.projectKey || 'triage' },
              { key: 'owner', content: asset.ownerAccountId || '—' },
              { key: 'team', content: asset.teamRef || '—' },
              { key: 'runbook', content: asset.runbookPageId || '—' },
              {
                key: 'actions',
                content: (
                  <Button onClick={() => doDeleteMapping(asset.externalId)} isDisabled={busy}>
                    Remove
                  </Button>
                ),
              },
            ],
          }))}
        />
      )}
    </Stack>
  );
};

const ruleError = (e) =>
  /forbidden/.test(String(e)) ? 'Administrator required to view or edit routing rules.' : String((e && e.message) || e);


const ConnectGuide = () => {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    invoke('getIntakeInfo')
      .then(setInfo)
      .catch(() => setInfo({ error: 'Could not load connection URLs (admin required).' }));
  }, []);
  const verificationUrl = info && info.verification && info.verification.url;
  const intakeUrl = info && info.url;
  return (
    <Stack space="space.300">
      <Heading size="medium">Connect SignalGraph to your tools</Heading>
      <Text>
        SignalGraph keeps monitoring in the background: alerts arrive as signed events, are deduplicated
        and correlated into one Jira incident per service, routed to the owning team, and briefed with
        affected items. You choose how each signal reaches us — pick one path per source.
      </Text>

      <Heading size="small">1 · Existing monitoring (Alertmanager / Grafana) — no new collector</Heading>
      <Text>
        In the Integrations tab, create a source with provider <strong>alertmanager</strong> or{' '}
        <strong>grafana</strong> and copy its secret once. Paste the provider URL shown there (plus{' '}
        <code>?source=&lt;sourceId&gt;</code>) into your Alertmanager webhook / Grafana contact point with
        the provider auth shown, map the service to its team/runbook, then use <strong>Send signed test
        event</strong>.
      </Text>

      <Heading size="small">2 · IoT / screen hardware (heartbeat + proof-of-play)</Heading>
      <Text>
        Your players/monitors already report heartbeat and play counts to your backend. Have that
        backend forward state changes as signed events (path 3), or run the optional self-hosted
        gateway (<code>external/gateway</code> in the repo) where hardware is reachable only from your
        network: it probes HTTP health, npm versions and basic hygiene, spools signed events durably,
        and holds no Jira credentials. A screen that goes dark should emit one <code>open</code> event
        (<code>signalType: screen_heartbeat</code>) and one <code>recovered</code> event when heartbeat
        and proof-of-play resume — SignalGraph creates, assigns and clears the incident from those.
      </Text>

      <Heading size="small">3 · Your app / APIs (submissions, queues, payments)</Heading>
      <Text>
        Your backend signs normalized events with your source secret (HMAC-SHA256,
        <code> X-SG-Source / X-SG-Event / X-SG-Key-Id / X-SG-Timestamp / X-SG-Signature</code> headers over
        the exact JSON body) and POSTs them to the intake URL below. Emit one event per state change
        (open/recovered) with a stable deduplicationKey — retries with the same eventId are safe and
        never double-counted.
      </Text>
      {intakeUrl ? <CodeBlock language="text" text={intakeUrl} /> : null}

      <Heading size="small">4 · “Fixed” verification loop (Jira Automation)</Heading>
      <Text>
        Technical incidents clear only when monitoring confirms recovery. Add a Jira Automation rule:
        trigger <strong>Issue transitioned → Done</strong>, condition: issue has the SignalGraph label,
        action: <strong>Send web request</strong> to the verification URL with header{' '}
        <code>X-SignalGraph-Secret</code> (your <code>SG_JIRA_WEBHOOK_SECRET</code> Forge variable) and
        body <code>{'{"issueKey":"{{issue.key}}","toStatus":"Done"}'}</code>. If no recovery signal has
        arrived, SignalGraph reopens the issue with an explanatory comment; once monitoring confirms,
        the clear stands (SignalGraph also clears automatically on the recovery signal itself).
        Communication tasks don’t use this loop — approving them in SignalGraph is the human attestation
        that the message was sent.
      </Text>
      {verificationUrl ? <CodeBlock language="text" text={verificationUrl} /> : null}
      {info && info.error ? <Text>{info.error}</Text> : null}
    </Stack>
  );
};

const RoutingRules = () => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const config = await invoke('getRoutingRules');
      setText(JSON.stringify(config, null, 2));
    } catch (e) {
      setError(ruleError(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await invoke('saveRoutingRules', { text });
      setNotice('Routing rules saved.');
    } catch (e) {
      setError(ruleError(e));
    } finally {
      setBusy(false);
    }
  };

  const loadDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      const config = await invoke('loadSmartAdDemoRules');
      setText(JSON.stringify(config, null, 2));
      setNotice('SmartAd demo routing rules loaded.');
    } catch (e) {
      setError(ruleError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.300">
      <Heading size="medium">Routing rules</Heading>
      <Text>
        First enabled match wins (priority ascending, then id). Rules can set project, issue type, owner,
        team, runbook, SLA and follow-up task templates. A task with requiresApproval is proposed for a
        human instead of created automatically. Empty fields fall back to the asset mapping.
      </Text>
      {error ? (
        <SectionMessage appearance="error" title="Routing rules error">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}
      {notice ? (
        <SectionMessage appearance="info" title="Done">
          <Text>{notice}</Text>
        </SectionMessage>
      ) : null}
      <TextArea name="routingRules" value={text} onChange={field(setText)} />
      <Inline space="space.100">
        <Button appearance="primary" onClick={save} isDisabled={busy}>
          Save rules
        </Button>
        <Button onClick={loadDemo} isDisabled={busy}>
          Load SmartAd demo rules
        </Button>
        <Button onClick={load} isDisabled={busy}>
          Reload
        </Button>
      </Inline>
      <Heading size="small">Example</Heading>
      <CodeBlock
        language="json"
        text={JSON.stringify(
          {
            version: 1,
            rules: [
              {
                id: 'critical-payments',
                enabled: true,
                priority: 10,
                match: { service: 'payments-*', environment: 'production', severityIn: ['critical'] },
                route: {
                  projectKey: 'MOBL',
                  teamRef: 'Payments Operations',
                  assigneeGroup: 'sg-payments-ops',
                  watcherGroups: ['sg-customer-support'],
                  skills: ['payments', 'settlement'],
                  slaMinutes: 60,
                },
                tasks: [
                  { key: 'mitigate', summary: 'Mitigate payments outage', assigneeGroup: 'sg-payments-ops', skills: ['payments'] },
                  { key: 'customer-comms', summary: 'Prepare customer communication', assigneeGroup: 'sg-customer-support', requiresApproval: true },
                ],
              },
            ],
          },
          null,
          2
        )}
      />
    </Stack>
  );
};

const App = () => (
  <Stack space="space.300">
    <Tabs id="signalgraph-tabs">
      <TabList>
        <Tab>Overview</Tab>
        <Tab>Incidents</Tab>
        <Tab>Monitored assets</Tab>
        <Tab>Dependency graph</Tab>
        <Tab>Integrations</Tab>
        <Tab>Automations</Tab>
        <Tab>Reports</Tab>
        <Tab>Settings</Tab>
      </TabList>
      <TabPanel>
        <Operations />
      </TabPanel>
      <TabPanel>
        <IncidentsTab />
      </TabPanel>
      <TabPanel>
        <AssetsTab />
      </TabPanel>
      <TabPanel>
        <DependencyTab />
      </TabPanel>
      <TabPanel>
        <Stack space="space.300">
          <IntegrationsCatalog />
          <Admin />
        </Stack>
      </TabPanel>
      <TabPanel>
        <RoutingRules />
      </TabPanel>
      <TabPanel>
        <ReportsTab />
      </TabPanel>
      <TabPanel>
        <ConnectGuide />
      </TabPanel>
    </Tabs>
  </Stack>
);

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
