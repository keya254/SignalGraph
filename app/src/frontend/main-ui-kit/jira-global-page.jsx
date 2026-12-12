import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  CodeBlock,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Lozenge,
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

const stateAppearance = (state) => {
  if (state === 'recovered' || state === 'resolved' || state === 'closed') return 'success';
  if (state === 'needs-owner' || state === 'unowned') return 'moved';
  return 'inprogress';
};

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

const Operations = () => {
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

  const counts = dash?.counts || { active: 0, unowned: 0, total: 0 };
  const incidents = dash?.incidents || [];

  return (
    <Stack space="space.300">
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

      <Heading size="small">SmartAd Media demo (synthetic) — Nairobi screens</Heading>
      <Text>
        Advertisers submit campaigns in the SmartAd app; applications are reviewed against criteria
        (approve, or deny with the reason so the customer can fix and resubmit). Approved ads play on
        20 screens around Nairobi; each screen reports heartbeat + proof-of-play counts.
      </Text>
      <Inline space="space.100">
        <Button appearance="primary" onClick={() => simulateScenario('smartad-screens-down')} isDisabled={loading}>
          2 screens down (CBD + Airport Rd)
        </Button>
        <Button onClick={() => simulateScenario('smartad-campaign-app-error')} isDisabled={loading}>
          Campaign app errors
        </Button>
        <Button onClick={() => simulateScenario('smartad-review-backlog')} isDisabled={loading}>
          Review backlog
        </Button>
        <Button onClick={() => simulateScenario('smartad-scheduler-error')} isDisabled={loading}>
          Playout scheduler errors
        </Button>
      </Inline>
      <Inline space="space.100">
        <Button onClick={() => simulateScenario('smartad-screens-down-recovery')} isDisabled={loading}>
          Recover both screens
        </Button>
        <Button onClick={() => simulateScenario('smartad-campaign-app-error-recovery')} isDisabled={loading}>
          Recover campaign app
        </Button>
        <Button onClick={seedDemo} isDisabled={loading}>
          Load demo mappings
        </Button>
      </Inline>
      {simMsg ? <Text>{simMsg}</Text> : null}

      {results ? <CodeBlock language="json" text={JSON.stringify(results, null, 2)} /> : null}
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
  const [testAsset, setTestAsset] = useState('payments-api-prod');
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
        assetId: testAsset,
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
        In Sources &amp; mappings, create a source with provider <strong>alertmanager</strong> or{' '}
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
    <Heading size="large">SignalGraph</Heading>
    <Tabs id="signalgraph-tabs">
      <TabList>
        <Tab>Operations</Tab>
        <Tab>Sources &amp; mappings</Tab>
        <Tab>Routing rules</Tab>
        <Tab>Connect &amp; setup</Tab>
      </TabList>
      <TabPanel>
        <Operations />
      </TabPanel>
      <TabPanel>
        <Admin />
      </TabPanel>
      <TabPanel>
        <RoutingRules />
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
