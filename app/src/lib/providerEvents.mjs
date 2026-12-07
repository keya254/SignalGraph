import { createHash } from 'node:crypto';

// Pure provider → canonical SignalGraph event normalization. Kept free of
// @forge/* imports so it can be unit tested against vendor fixtures with Node.

const MAX_ALERTS = 100;
const MAX_LABELS = 40;
const MAX_LABEL_LEN = 200;
const MAX_ANNOTATIONS = 10;
const MAX_ANNOTATION_LEN = 1000;
const MAX_EVIDENCE_VALUES = 10;

export const PROVIDER_TYPES = ['generic', 'alertmanager', 'grafana'];

function trimmed(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function pickString(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

// Keep only a bounded set of string-ish label values; drop nested/oversized data.
function sanitizeLabels(labels) {
  const out = {};
  if (!labels || typeof labels !== 'object') return out;
  for (const key of Object.keys(labels).sort().slice(0, MAX_LABELS)) {
    const value = labels[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      const text = String(value);
      if (text.length <= MAX_LABEL_LEN) out[key] = text;
    }
  }
  return out;
}

function sanitizeAnnotations(annotations) {
  const out = {};
  if (!annotations || typeof annotations !== 'object') return out;
  for (const key of Object.keys(annotations).slice(0, MAX_ANNOTATIONS)) {
    const value = annotations[key];
    if (typeof value === 'string') {
      out[key] = value.length <= MAX_ANNOTATION_LEN ? value : `${value.slice(0, MAX_ANNOTATION_LEN)}…`;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      out[key] = String(value);
    }
  }
  return out;
}

function sanitizeValues(values) {
  const out = {};
  if (!values || typeof values !== 'object') return out;
  for (const key of Object.keys(values).slice(0, MAX_EVIDENCE_VALUES)) {
    const value = values[key];
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

function validTime(value) {
  const text = trimmed(value);
  if (!text || text.startsWith('0001-')) return null;
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : text;
}

function urlOrNull(value) {
  const text = trimmed(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return text.length <= MAX_ANNOTATION_LEN ? text : null;
  } catch {
    return null;
  }
}

export function mapStatus(value) {
  const text = String(value || '').toLowerCase();
  if (text === 'resolved' || text === 'ok' || text === 'recovered') return 'recovered';
  return 'open';
}

// Prefer the provider's stable alert fingerprint; otherwise hash the labels.
export function stableAlertFingerprint(alert) {
  const provided = trimmed(alert && alert.fingerprint);
  if (provided) return provided.slice(0, 100);
  const labels = sanitizeLabels(alert && alert.labels);
  const basis = Object.keys(labels)
    .map((key) => `${key}=${labels[key]}`)
    .join(',');
  return createHash('sha256').update(basis, 'utf8').digest('hex').slice(0, 32);
}

function normalizeOne(provider, alert, group, ctx) {
  const labels = sanitizeLabels({ ...(group.commonLabels || {}), ...(alert.labels || {}) });
  const annotations = sanitizeAnnotations({ ...(group.commonAnnotations || {}), ...(alert.annotations || {}) });
  const status = mapStatus(alert.status || group.status);
  const fingerprint = stableAlertFingerprint({ ...alert, labels });

  const alertname = pickString(labels, ['alertname', 'alert_name', 'alert']) || 'Alert';
  const assetId =
    pickString(labels, ['service', 'asset_id', 'asset', 'target', 'instance', 'job']) ||
    ctx.assetId ||
    'unknown';
  const environment = pickString(labels, ['environment', 'env']) || ctx.environment || 'production';
  const severity = pickString(labels, ['severity']) || 'warning';
  const summary = pickString(annotations, ['summary', 'description', 'message']) || alertname;

  const startsAt = validTime(alert.startsAt);
  const endsAt = validTime(alert.endsAt);
  const observedAt = (status === 'recovered' ? endsAt : startsAt) || new Date(ctx.now).toISOString();

  // Stable per alert + lifecycle transition so repeated deliveries are exact
  // retries while a firing→resolved transition is a distinct event.
  const eventId = `${provider}:${fingerprint}:${status}:${startsAt || ''}`.slice(0, 200);
  const deduplicationKey = `${provider}:${fingerprint}`.slice(0, 200);

  const evidence = {
    provider,
    alertname,
    status,
    labels,
    annotations,
    startsAt: alert.startsAt || null,
    endsAt: alert.endsAt || null,
    generatorURL: urlOrNull(alert.generatorURL || alert.dashboardURL || group.externalURL),
    groupKey: trimmed(group.groupKey) || null,
  };
  if (provider === 'grafana') evidence.values = sanitizeValues(alert.values);

  return {
    eventId,
    source: ctx.sourceId,
    signalType: 'alert',
    assetId: String(assetId).slice(0, 200),
    environment: String(environment).slice(0, 50),
    status,
    severity: String(severity).slice(0, 50),
    summary: String(summary).slice(0, 2000),
    observedAt,
    deduplicationKey,
    evidence,
  };
}

// Normalize a grouped provider payload into one canonical event per alert.
// Returns { events, alerts, skipped }; throws with a machine-readable message
// when the payload is not a recognizable alerting webhook.
export function normalizeProviderPayload(provider, payload, ctx = {}) {
  if (provider !== 'alertmanager' && provider !== 'grafana') {
    throw new Error('unknown_provider');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('invalid_payload');
  }
  const alerts = payload.alerts;
  if (!Array.isArray(alerts)) throw new Error('missing_alerts');

  const context = {
    sourceId: ctx.sourceId,
    environment: ctx.environment,
    assetId: ctx.assetId,
    now: Number.isFinite(ctx.now) ? ctx.now : Date.now(),
  };
  if (!context.sourceId) throw new Error('missing_source');

  const group = {
    commonLabels: payload.commonLabels,
    commonAnnotations: payload.commonAnnotations,
    status: payload.status || payload.state,
    groupKey: payload.groupKey,
    externalURL: payload.externalURL,
  };

  const events = [];
  let skipped = 0;
  for (const alert of alerts.slice(0, MAX_ALERTS)) {
    if (!alert || typeof alert !== 'object') {
      skipped += 1;
      continue;
    }
    events.push(normalizeOne(provider, alert, group, context));
  }

  return { events, alerts: alerts.length, skipped };
}
