import { randomBytes, createHmac } from 'node:crypto';
import { webTrigger } from '@forge/api';
import * as repo from './repo';
import { AssetMappingSchema, SourceConfigSchema } from './schema';
import { canonicalPrefix, computeSignature } from './signing';
import { handleIntake, handleProviderIntake } from './intake';
import { GRAFANA_SIGNATURE_HEADER } from './providerAuth.mjs';
import {
  buildTestEvent,
  eventContract,
  isValidSourceId,
  normalizeMapping,
  normalizeSourceId,
  publicAsset,
  publicSource,
} from './sourceConfig';

function newSecret() {
  return randomBytes(32).toString('base64');
}

function newKeyId() {
  return `k${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
}

async function audit(action, fields) {
  const at = new Date().toISOString();
  const operationId = `${action}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await repo.addAudit({ operationId, action, at, ...fields });
  } catch (e) {
    console.error('[sources] audit_failed', action, String(e));
  }
}

export async function listSourcesSafe() {
  const sources = (await repo.listSources()).filter(Boolean);
  const health = await Promise.all(sources.map((s) => repo.getSourceHealth(s.sourceId)));
  return sources
    .map((source, i) => publicSource({ ...source, ...(health[i] || {}) }))
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId));
}

// Create a source and return its signing secret ONCE. Only the public (secret-free)
// record is stored in listings; the secret lives in KVS for intake verification.
export async function createSource(input, actorAccountId) {
  const parsed = SourceConfigSchema.parse(input || {});
  const sourceId = normalizeSourceId(parsed.sourceId);
  if (!isValidSourceId(sourceId)) {
    throw new Error('invalid_source_id: use 2-64 lowercase letters, digits, dot, dash or underscore');
  }
  const existing = await repo.getSource(sourceId);
  if (existing) throw new Error('source_exists');

  const now = new Date().toISOString();
  const record = {
    sourceId,
    name: parsed.name || '',
    environment: parsed.environment || 'production',
    provider: parsed.provider || 'generic',
    signatureHeader: parsed.signatureHeader || null,
    timestampHeader: parsed.timestampHeader || null,
    enabled: true,
    mappingVersion: 'v1',
    keyId: newKeyId(),
    secret: newSecret(),
    createdAt: now,
    createdBy: actorAccountId || null,
  };
  await repo.putSource(record);
  await audit('source.create', { sourceId, actorAccountId: actorAccountId || null });
  return { source: publicSource(record), secret: record.secret, keyId: record.keyId };
}

// Rotate the signing key and reveal the new secret once. The old key ID stops
// verifying immediately, so senders must be updated before their next delivery.
export async function rotateSource(sourceIdRaw, actorAccountId) {
  const sourceId = normalizeSourceId(sourceIdRaw);
  const existing = await repo.getSource(sourceId);
  if (!existing) throw new Error('source_not_found');
  const now = new Date().toISOString();
  const record = {
    ...existing,
    enabled: true,
    secret: newSecret(),
    keyId: newKeyId(),
    rotatedAt: now,
    rotatedBy: actorAccountId || null,
  };
  await repo.putSource(record);
  await audit('source.rotate', { sourceId, actorAccountId: actorAccountId || null });
  return { source: publicSource(record), secret: record.secret, keyId: record.keyId };
}

// Revoke disables the source and clears its secret so no further events verify.
export async function revokeSource(sourceIdRaw, actorAccountId) {
  const sourceId = normalizeSourceId(sourceIdRaw);
  const existing = await repo.getSource(sourceId);
  if (!existing) throw new Error('source_not_found');
  const now = new Date().toISOString();
  const record = {
    ...existing,
    enabled: false,
    secret: null,
    keyId: null,
    revokedAt: now,
    revokedBy: actorAccountId || null,
  };
  await repo.putSource(record);
  await audit('source.revoke', { sourceId, actorAccountId: actorAccountId || null });
  return { source: publicSource(record) };
}

export async function listMappings() {
  const assets = (await repo.listAssets()).filter(Boolean);
  return assets.map(publicAsset).sort((a, b) => a.externalId.localeCompare(b.externalId));
}

export async function saveMapping(input, actorAccountId) {
  const parsed = AssetMappingSchema.parse(input || {});
  const externalId = String(parsed.externalId || '').trim();
  if (!externalId) throw new Error('asset_required');
  if (!isValidSourceId(parsed.sourceId) && parsed.sourceId) {
    throw new Error('invalid_source_id: map to a known source id or leave blank');
  }
  if (parsed.sourceId) {
    const source = await repo.getSource(normalizeSourceId(parsed.sourceId));
    if (!source) throw new Error('source_not_found');
  }
  if (parsed.runbookPageId && !/^\d{1,40}$/.test(parsed.runbookPageId)) {
    throw new Error('invalid_runbook_page_id: digits only');
  }
  const existing = await repo.getAsset(externalId);
  const record = normalizeMapping(parsed, existing, actorAccountId, new Date().toISOString());
  await repo.putAsset(record);
  await audit('asset.map', { externalId, actorAccountId: actorAccountId || null });
  return publicAsset(record);
}

export async function deleteMapping(externalIdRaw, actorAccountId) {
  const externalId = String(externalIdRaw || '').trim();
  if (!externalId) throw new Error('asset_required');
  await repo.deleteAsset(externalId);
  await audit('asset.unmap', { externalId, actorAccountId: actorAccountId || null });
  return { externalId, deleted: true };
}

async function resolveWebTriggerUrl(key) {
  try {
    return { url: await webTrigger.getUrl(key), error: null };
  } catch (e) {
    return { url: null, error: String((e && e.message) || e) };
  }
}

export async function getIntakeInfo() {
  const [generic, alertmanager, grafana, verification] = await Promise.all([
    resolveWebTriggerUrl('intake'),
    resolveWebTriggerUrl('intake-alertmanager'),
    resolveWebTriggerUrl('intake-grafana'),
    resolveWebTriggerUrl('jira-transition'),
  ]);

  return {
    url: generic.url,
    error: generic.error,
    providers: {
      alertmanager,
      grafana,
    },
    providerGuides: {
      generic:
        'Sign the canonical prefix plus the exact UTF-8 body with HMAC-SHA256 using the base64-decoded source secret.',
      alertmanager:
        'Append ?source=<sourceId> to the Alertmanager URL. Add http_config.authorization (Bearer <secret>) or basic_auth (password = <secret>) to the webhook receiver. Alertmanager does not sign payloads itself.',
      grafana:
        'Append ?source=<sourceId> to the Grafana URL. Enable HMAC signature on the webhook contact point with the source secret (header X-Grafana-Alerting-Signature). If you configure a timestamp header, set the same header name on the source.',
    },
    verification,
    verificationGuide:
      'Jira Automation: when an issue transitions to Done, send a web request (POST JSON {"issueKey":"{{issue.key}}","toStatus":"Done"}) to the verification URL with header X-SignalGraph-Secret set to your SG_JIRA_WEBHOOK_SECRET Forge variable. SignalGraph confirms against monitoring recovery signals — confirmed clears stay Done, unconfirmed ones are reopened with a comment.',
    contract: eventContract(),
  };
}

// Build a minimal vendor-shaped payload so a provider source can be verified
// through the real provider verifier + normalizer, not just the generic path.
function providerTestBody(provider, { sourceId, assetId, environment, now }) {
  const asset = String(assetId || 'test-service').trim() || 'test-service';
  const env = String(environment || 'production').trim() || 'production';
  const alertname = 'SignalGraph test alert';
  return {
    version: provider === 'grafana' ? '1' : '4',
    receiver: 'signalgraph-test',
    status: 'firing',
    state: 'alerting',
    groupKey: `sigtest:${sourceId}`,
    commonLabels: {},
    commonAnnotations: {},
    externalURL: null,
    alerts: [
      {
        status: 'firing',
        labels: {
          alertname,
          service: asset,
          environment: env,
          severity: 'info',
        },
        annotations: { summary: 'SignalGraph signed test event' },
        startsAt: new Date(now).toISOString(),
        endsAt: '0001-01-01T00:00:00Z',
        generatorURL: 'https://signalgraph.invalid/test',
        fingerprint: `sigtest-${sourceId}-${asset}`.replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 100),
      },
    ],
  };
}

// Signs and delivers a test event through the real intake pipeline so an admin can
// verify setup end-to-end without the dev-only diagnostics trigger.
export async function sendSignedTestEvent(input, actorAccountId) {
  const sourceId = normalizeSourceId(input && input.sourceId);
  const source = await repo.getSource(sourceId);
  if (!source || !source.enabled || !source.secret) throw new Error('source_unavailable');

  const provider = source.provider || 'generic';
  const environment = (input && input.environment) || source.environment || 'production';
  const assetId = (input && input.assetId) || 'test-service';

  if (provider === 'alertmanager' || provider === 'grafana') {
    const now = Date.now();
    const payload = providerTestBody(provider, { sourceId, assetId, environment, now });
    const body = JSON.stringify(payload);
    const headers = { 'x-sg-source': sourceId };
    if (provider === 'alertmanager') {
      headers.authorization = `Bearer ${source.secret}`;
    } else {
      const signatureHeader = source.signatureHeader || GRAFANA_SIGNATURE_HEADER;
      let signed = body;
      if (source.timestampHeader) {
        const timestamp = String(Math.floor(now / 1000));
        headers[source.timestampHeader] = timestamp;
        signed = `${timestamp}:${body}`;
      }
      headers[signatureHeader] = createHmac('sha256', source.secret).update(signed, 'utf8').digest('hex');
    }
    const result = await handleProviderIntake(provider, { method: 'POST', headers, body });
    const tested = result.body && Array.isArray(result.body.results) ? result.body.results[0] : null;
    await audit('source.test', {
      sourceId,
      actorAccountId: actorAccountId || null,
      provider,
      eventId: tested && tested.eventId,
    });
    return { provider, payload, result };
  }

  const event = buildTestEvent({ ...input, sourceId, environment });
  const body = JSON.stringify(event);
  const ts = String(Math.floor(Date.now() / 1000));
  const prefix = canonicalPrefix({
    method: 'POST',
    source: sourceId,
    eventId: event.eventId,
    keyId: source.keyId,
    timestamp: ts,
  });
  const signature = computeSignature(source.secret, prefix, body);
  const result = await handleIntake({
    method: 'POST',
    headers: {
      'x-sg-source': sourceId,
      'x-sg-event': event.eventId,
      'x-sg-key-id': source.keyId,
      'x-sg-timestamp': ts,
      'x-sg-signature': signature,
    },
    body,
  });
  await audit('source.test', { sourceId, actorAccountId: actorAccountId || null, eventId: event.eventId });
  return { event, result };
}
