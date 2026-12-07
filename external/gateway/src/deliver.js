import { signEvent } from './signer.js';
import { readLimitedBody } from './http.js';

const DEFAULT_TIMEOUT_MS = 60000;
const MAX_RESPONSE_BYTES = 64 * 1024;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Exponential backoff with bounded full jitter.
export function backoffDelay(
  attempts,
  { baseMs = 1000, maxMs = 5 * 60 * 1000, jitterRatio = 0.25, random = Math.random } = {}
) {
  const exponent = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempts));
  const jitter = exponent * jitterRatio * (random() * 2 - 1);
  return Math.max(0, Math.round(exponent + jitter));
}

// One delivery attempt. The caller (spool worker) owns retries/backoff so the
// stable eventId survives restarts.
export async function deliverOnce(
  { intakeUrl, source, keyId, secret, timeoutMs = DEFAULT_TIMEOUT_MS, maxResponseBytes = MAX_RESPONSE_BYTES },
  event
) {
  const body = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signEvent({
    source,
    eventId: event.eventId,
    keyId,
    secret,
    body,
    timestamp,
    method: 'POST',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(intakeUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sg-source': source,
        'x-sg-event': event.eventId,
        'x-sg-key-id': keyId,
        'x-sg-timestamp': timestamp,
        'x-sg-signature': signature,
      },
      body,
      signal: controller.signal,
    });

    let json = {};
    try {
      const text = await readLimitedBody(res.body, maxResponseBytes);
      json = text ? JSON.parse(text) : {};
    } catch (e) {
      json = { error: String(e.message || e).slice(0, 200), truncated: true };
    }

    if (res.status >= 200 && res.status < 300) {
      return { ok: true, status: res.status, body: json, retryable: false };
    }
    // 4xx (except 429) is not retryable; retrying cannot change the outcome.
    const retryable = !(res.status >= 400 && res.status < 500 && res.status !== 429);
    return {
      ok: false,
      status: res.status,
      body: json,
      retryable,
      error: `http_${res.status}`,
    };
  } catch (e) {
    if (controller.signal.aborted) {
      return { ok: false, retryable: true, error: 'timeout' };
    }
    return { ok: false, retryable: true, error: String((e && e.message) || e).slice(0, 300) };
  } finally {
    clearTimeout(timer);
  }
}

// Convenience wrapper that retries in-process. The spool worker uses deliverOnce
// so retries persist across restarts.
export async function deliverEvent(cfg, event, { retries = 3, random = Math.random } = {}) {
  let last = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    last = await deliverOnce(cfg, event);
    if (last.ok || !last.retryable) return last;
    if (attempt < retries) await sleep(backoffDelay(attempt, { random }));
  }
  return last || { ok: false, retryable: true, error: 'delivery_failed' };
}
