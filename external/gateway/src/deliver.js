import { signEvent } from './signer.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function deliverEvent({ intakeUrl, source, keyId, secret }, event, { retries = 3 } = {}) {
  const body = JSON.stringify(event);
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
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
      });
      const text = await res.text();
      let json;
      try { json = JSON.parse(text); } catch { json = { raw: text }; }
      if (res.status >= 200 && res.status < 300) {
        return { ok: true, status: res.status, body: json };
      }
      // 4xx (except 429) is not retryable.
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        return { ok: false, status: res.status, body: json, retryable: false };
      }
      lastErr = { ok: false, status: res.status, body: json, retryable: true };
    } catch (e) {
      lastErr = { ok: false, error: String(e), retryable: true };
    }
    if (attempt < retries) {
      const backoff = Math.min(1000 * 2 ** attempt, 10000) + Math.floor(Math.random() * 250);
      await sleep(backoff);
    }
  }
  return lastErr || { ok: false, error: 'delivery_failed' };
}
