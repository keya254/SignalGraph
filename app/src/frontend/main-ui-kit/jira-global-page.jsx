import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  CodeBlock,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Lozenge,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const Kpi = ({ label, value }) => (
  <Stack space="space.0">
    <Text>{label}</Text>
    <Heading size="medium">{String(value ?? 0)}</Heading>
  </Stack>
);

const stateAppearance = (state) => {
  if (state === 'recovered' || state === 'resolved' || state === 'closed') return 'success';
  if (state === 'needs-owner' || state === 'unowned') return 'moved';
  return 'inprogress';
};

const App = () => {
  const [dash, setDash] = useState(null);
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [simMsg, setSimMsg] = useState(null);

  const load = useCallback(async () => {
    try {
      setDash(await invoke('getDashboard'));
    } catch (e) {
      setDash({ error: String(e) });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  const counts = dash?.counts || { active: 0, unowned: 0, total: 0 };
  const incidents = dash?.incidents || [];

  return (
    <Stack space="space.300">
      <Heading size="large">SignalGraph / Operations</Heading>
      <Inline space="space.400">
        <Kpi label="Active" value={counts.active} />
        <Kpi label="Unowned" value={counts.unowned} />
        <Kpi label="Total incidents" value={counts.total} />
      </Inline>

      {incidents.length === 0 ? (
        <EmptyState
          header="No incidents yet"
          description="Send a signed event to the web trigger to see incidents appear here."
        />
      ) : (
        <DynamicTable
          head={{
            cells: [
              { key: 'key', content: 'Incident' },
              { key: 'asset', content: 'Service' },
              { key: 'signal', content: 'Signal' },
              { key: 'state', content: 'State' },
              { key: 'severity', content: 'Severity' },
              { key: 'lastSeen', content: 'Last seen' },
            ],
          }}
          rows={incidents.map((incident) => ({
            key: incident.key,
            cells: [
              { key: 'key', content: incident.key },
              { key: 'asset', content: incident.assetId || '—' },
              { key: 'signal', content: incident.signalType || '—' },
              { key: 'state', content: <Lozenge appearance={stateAppearance(incident.state)}>{incident.state}</Lozenge> },
              { key: 'severity', content: incident.severity || '—' },
              { key: 'lastSeen', content: incident.lastSeen || '—' },
            ],
          }))}
        />
      )}

      <Inline space="space.200">
        <Button appearance="primary" onClick={runDiag} isDisabled={loading}>
          {loading ? 'Running...' : 'Run integration diagnostics'}
        </Button>
        <Button onClick={load}>Refresh</Button>
      </Inline>

      <Heading size="small">Simulator</Heading>
      <Inline space="space.200">
        <Button onClick={() => simulateScenario('outage')} isDisabled={loading}>
          Send outage event
        </Button>
        <Button onClick={() => simulateScenario('duplicates')} isDisabled={loading}>
          Send 5 duplicate observations
        </Button>
        <Button onClick={() => simulateScenario('recovery')} isDisabled={loading}>
          Send recovery
        </Button>
      </Inline>
      {simMsg ? <Text>{simMsg}</Text> : null}

      {results ? <CodeBlock language="json" text={JSON.stringify(results, null, 2)} /> : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
