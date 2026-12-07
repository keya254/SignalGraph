import { createHash } from 'node:crypto';
import { EventSchema } from './schema';
import { canonicalPrefix, computeSignature, safeEqualHex } from './signing';
import { processEvent } from './processing';
import { routeIncident } from './routing';
import * as repo from './repo';

const SKEW_SECONDS = 300;
const MAX_BODY_BYTES = 64 * 1024;
const ID_RE = /^[A-Za-z0-9_.-]{1,200}$/;

// Forge web triggers expose headers as an object whose values may be arrays.
// Do a case-insensitive lookup and normalise to a single string.
function header(headers, name) {
  if (!headers) return undefined;
  const lower = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower) {
      const v = headers[k];
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

function json(statusCode, body) {
  return { statusCode, body };
}

// Core intake logic. Returns { statusCode, body }. Stateless apart from KVS writes,
// so it is easy to unit test and reused by the web trigger wrapper.
export async function handleIntake(event) {
  const method = String(event.method || 'POST').toUpperCase();
  if (method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const sourceId = header(event.headers, 'x-sg-source');
  const eventId = header(event.headers, 'x-sg-event');
  const keyId = header(event.headers, 'x-sg-key-id');
  const timestamp = header(event.headers, 'x-sg-timestamp');
  const signature = header(event.headers, 'x-sg-signature');
  const body = typeof event.body === 'string' ? event.body : '';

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
  if (!source || !source.enabled) return json(401, { error: 'unknown_source' });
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

  // Replay / conflict handling using a payload hash.
  const payloadHash = createHash('sha256').update(body, 'utf8').digest('hex');
  const existing = await repo.getInbox(sourceId, eventId);
  if (existing) {
    if (existing.payloadHash === payloadHash) {
      // Exact retry: acknowledge without repeating side effects.
      return json(200, { eventId, status: 'duplicate_accepted', receiptId: existing.receiptId });
    }
    return json(409, { error: 'event_id_conflict' });
  }

  // Durably accept BEFORE acknowledging (202 only after this write succeeds).
  const receiptId = `rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const inboxRecord = {
    sourceId,
    eventId,
    payloadHash,
    receivedAt: new Date().toISOString(),
    status: 'accepted',
    receiptId,
    event: parsed,
    processed: false,
  };
  await repo.putInbox(inboxRecord);

  // Best-effort synchronous processing. Idempotent per eventId because exact retries
  // return early (200) before this point. If it fails we still ack (already durable)
  // and leave processed=false for reconciliation.
  let processed;
  let incident;
  try {
    processed = await processEvent(parsed);
    incident = await routeIncident(parsed, processed.correlation);
    await repo.putInbox({
      ...inboxRecord,
      processed: true,
      fingerprint: processed.fingerprint,
      incidentKey: incident && incident.key,
    });
  } catch (e) {
    console.error('[intake] processing_failed', eventId, String(e && e.message ? e.message : e));
  }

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
