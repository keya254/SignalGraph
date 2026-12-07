import { createHash } from 'node:crypto';
import { EventSchema } from './schema';
import { canonicalPrefix, computeSignature, safeEqualHex } from './signing';
import { processClaimed } from './inboxProcessing';
import { normalizeProviderPayload } from './providerEvents.mjs';
import { headerValue, verifyAlertmanagerAuth, verifyGrafanaSignature } from './providerAuth.mjs';
import * as repo from './repo';

const SKEW_SECONDS = 300;
const MAX_BODY_BYTES = 64 * 1024;
const ID_RE = /^[A-Za-z0-9_.-]{1,200}$/;

function json(statusCode, body) {
  return { statusCode, body };
}

function bodyOf(event) {
  return typeof event.body === 'string' ? event.body : '';
}

function requestSourceId(event) {
  const query = event && event.queryParameters;
  const fromQuery = Array.isArray(query && query.source) ? query.source[0] : query && query.source;
  return (
    headerValue(event && event.headers, 'x-sg-source') ||
    (typeof fromQuery === 'string' ? fromQuery : undefined)
  );
}

// Durable acceptance + best-effort inline processing, shared by the generic
// X-SG-* intake and the provider adapters. The caller has authenticated the
// source and validated the normalized event shape.
export async function acceptNormalizedEvent({ sourceId, eventId, payloadHash, event }) {
  const existing = await repo.getInbox(sourceId, eventId);
  if (existing) {
    if (existing.payloadHash === payloadHash) {
      // Exact retry: acknowledge without repeating side effects.
      return json(200, { eventId, status: 'duplicate_accepted', receiptId: existing.receiptId });
    }
    return json(409, { error: 'event_id_conflict' });
  }

  const receiptId = `rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const inboxRecord = {
    sourceId,
    eventId,
    payloadHash,
    receivedAt: new Date().toISOString(),
    status: 'accepted',
    stage: 'received',
    attempts: 0,
    receiptId,
    event,
    processed: false,
  };
  // Durable acceptance happens here; the 202 is only returned after this write.
  await repo.putInbox(inboxRecord);
  try {
    const health = await repo.getSourceHealth(sourceId);
    const accepted = ((health && health.delivery && health.delivery.accepted) || 0) + 1;
    await repo.recordSourceDelivery(sourceId, {
      lastEventId: eventId,
      lastStatus: 'accepted',
      delivery: { accepted, lastError: null },
    });
  } catch (e) {
    console.error('[intake] delivery_health_failed', String(e));
  }

  // Best-effort inline processing. If it fails or the invocation is cut short, the
  // event stays durable and the scheduled reconciler retries it / dead-letters it.
  let outcome = null;
  try {
    const claimed = await repo.claimInbox(sourceId, eventId);
    if (claimed) outcome = await processClaimed(claimed);
  } catch (e) {
    console.error('[intake] processing_failed', eventId, String(e && e.message ? e.message : e));
  }

  try {
    if (outcome && outcome.ok) {
      await repo.recordSourceDelivery(sourceId, { lastStatus: 'processed' });
    } else if (outcome && !outcome.ok) {
      await repo.recordSourceDelivery(sourceId, {
        lastStatus: outcome.deadLetter ? 'dead_letter' : 'processing_failed',
        delivery: { lastError: String(outcome.error || '').slice(0, 200) },
      });
    }
  } catch (e) {
    console.error('[intake] delivery_health_failed', String(e));
  }

  const processed = outcome && outcome.ok ? outcome.processed : null;
  const incident = outcome && outcome.ok ? outcome.incident : null;

  return json(202, {
    eventId,
    status: 'accepted',
    receiptId,
    ...(processed
      ? {
          fingerprint: processed.fingerprint,
          occurrenceCount: processed.occurrenceCount,
          incidentKey: incident ? incident.key : undefined,
        }
      : {}),
  });
}

// Core generic intake logic. Returns { statusCode, body }. Stateless apart from
// KVS writes, so it is easy to unit test and reused by the web trigger wrapper.
export async function handleIntake(event) {
  const method = String(event.method || 'POST').toUpperCase();
  if (method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const sourceId = headerValue(event.headers, 'x-sg-source');
  const eventId = headerValue(event.headers, 'x-sg-event');
  const keyId = headerValue(event.headers, 'x-sg-key-id');
  const timestamp = headerValue(event.headers, 'x-sg-timestamp');
  const signature = headerValue(event.headers, 'x-sg-signature');
  const body = bodyOf(event);

  const required = { source: sourceId, event: eventId, keyId, timestamp, signature };
  for (const [field, value] of Object.entries(required)) {
    if (!value) return json(401, { error: 'missing_header', header: field });
  }

  // Identifier + format guards (prevent header injection / odd encodings).
  if (!ID_RE.test(sourceId) || !ID_RE.test(eventId) || !ID_RE.test(keyId)) {
    return json(400, { error: 'bad_identifier' });
  }
  if (!/^\d{1,12}$/.test(timestamp)) return json(400, { error: 'bad_timestamp' });
  if (!/^[0-9a-f]{64}$/.test(signature)) return json(401, { error: 'bad_signature_format' });
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) return json(413, { error: 'payload_too_large' });

  // Resolve a registered, enabled source and its active key.
  const source = await repo.getSource(sourceId);
  if (!source || !source.enabled || !source.secret) return json(401, { error: 'unknown_source' });
  if (source.keyId !== keyId) return json(401, { error: 'unknown_key' });

  // Reject stale/forged timestamps.
  const nowSeconds = Math.floor(Date.now() / 1000);
  const ts = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > SKEW_SECONDS) {
    return json(401, { error: 'stale_timestamp' });
  }

  // Verify the HMAC over the canonical prefix + exact body bytes.
  const prefix = canonicalPrefix({ method, source: sourceId, eventId, keyId, timestamp });
  const expected = computeSignature(source.secret, prefix, body);
  if (!safeEqualHex(expected, signature)) return json(401, { error: 'bad_signature' });

  // Parse + validate payload.
  let parsed;
  try {
    parsed = EventSchema.parse(JSON.parse(body));
  } catch (e) {
    return json(400, { error: 'invalid_schema', detail: String(e.message || e) });
  }
  if (parsed.eventId !== eventId) return json(400, { error: 'event_id_mismatch' });
  if (parsed.source !== sourceId) return json(400, { error: 'source_mismatch' });

  const payloadHash = createHash('sha256').update(body, 'utf8').digest('hex');
  return acceptNormalizedEvent({ sourceId, eventId, payloadHash, event: parsed });
}

// Provider-specific intake (Prometheus Alertmanager, Grafana). Authenticates with
// the provider's documented scheme, then normalizes every alert in the delivery
// into a canonical event. One webhook call can carry multiple alerts.
export async function handleProviderIntake(provider, event) {
  const method = String(event.method || 'POST').toUpperCase();
  if (method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const body = bodyOf(event);
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) return json(413, { error: 'payload_too_large' });

  const sourceId = requestSourceId(event);
  if (!sourceId || !ID_RE.test(String(sourceId))) return json(400, { error: 'missing_source' });

  const source = await repo.getSource(sourceId);
  if (!source || !source.enabled || !source.secret) return json(401, { error: 'unknown_source' });
  if ((source.provider || 'generic') !== provider) {
    return json(401, { error: 'source_provider_mismatch' });
  }

  const auth =
    provider === 'alertmanager'
      ? verifyAlertmanagerAuth(event.headers, source)
      : verifyGrafanaSignature({ headers: event.headers, body, source });
  if (!auth.ok) return json(401, { error: auth.error });

  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  let normalized;
  try {
    normalized = normalizeProviderPayload(provider, payload, {
      sourceId,
      environment: source.environment,
      now: Date.now(),
    });
  } catch (e) {
    return json(400, { error: String(e.message || e) });
  }
  if (normalized.events.length === 0) return json(400, { error: 'no_alerts' });

  const results = [];
  let accepted = 0;
  let duplicates = 0;
  let conflicts = 0;
  let processed = 0;

  for (const candidate of normalized.events) {
    let parsed;
    try {
      parsed = EventSchema.parse(candidate);
    } catch (e) {
      results.push({ eventId: candidate.eventId, status: 'invalid', error: String(e.message || e) });
      conflicts += 1;
      continue;
    }
    const payloadHash = createHash('sha256')
      .update(JSON.stringify(parsed), 'utf8')
      .digest('hex');
    const outcome = await acceptNormalizedEvent({
      sourceId,
      eventId: parsed.eventId,
      payloadHash,
      event: parsed,
    });
    if (outcome.statusCode === 202) accepted += 1;
    else if (outcome.statusCode === 200) duplicates += 1;
    else conflicts += 1;
    if (outcome.body && outcome.body.incidentKey) processed += 1;
    results.push({
      eventId: parsed.eventId,
      statusCode: outcome.statusCode,
      ...outcome.body,
    });
  }

  const statusCode = accepted > 0 ? 202 : duplicates > 0 ? 200 : 409;
  return json(statusCode, {
    provider,
    alerts: normalized.alerts,
    skipped: normalized.skipped,
    accepted,
    duplicates,
    conflicts,
    processed,
    results,
  });
}
