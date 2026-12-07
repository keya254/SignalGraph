import { createHmac, timingSafeEqual } from 'node:crypto';

// Provider-specific request authentication. The SignalGraph X-SG-* HMAC contract
// is NOT reused here: each provider uses its own documented scheme over its own
// raw bytes. Pure module (no @forge/*) for fixture-based testing.

const SKEW_SECONDS = 300;
export const GRAFANA_SIGNATURE_HEADER = 'x-grafana-alerting-signature';

export function headerValue(headers, name) {
  if (!headers) return undefined;
  const lower = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      const value = headers[key];
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

export function safeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

// Prometheus Alertmanager does not sign webhooks, so require HTTP auth
// (http_config.authorization Bearer token or basic_auth password).
export function verifyAlertmanagerAuth(headers, source) {
  if (!source || !source.secret) return { ok: false, error: 'source_unavailable' };
  const raw = headerValue(headers, 'authorization');
  if (!raw) return { ok: false, error: 'missing_authorization' };
  const text = String(raw).trim();

  const bearer = /^Bearer\s+(.+)$/i.exec(text);
  if (bearer) {
    return safeEqualString(bearer[1].trim(), source.secret)
      ? { ok: true, scheme: 'bearer' }
      : { ok: false, error: 'bad_token' };
  }

  const basic = /^Basic\s+(.+)$/i.exec(text);
  if (basic) {
    let decoded = '';
    try {
      decoded = Buffer.from(basic[1].trim(), 'base64').toString('utf8');
    } catch {
      return { ok: false, error: 'bad_basic_auth' };
    }
    const sep = decoded.indexOf(':');
    const password = sep >= 0 ? decoded.slice(sep + 1) : '';
    return safeEqualString(password, source.secret)
      ? { ok: true, scheme: 'basic' }
      : { ok: false, error: 'bad_token' };
  }

  return { ok: false, error: 'unsupported_authorization' };
}

// Grafana signs the raw body with HMAC-SHA256 and sends a hex signature. If a
// timestamp header is configured, the signed value is `${timestamp}:${body}`.
export function verifyGrafanaSignature({ headers, body, source, now = Date.now() }) {
  if (!source || !source.secret) return { ok: false, error: 'source_unavailable' };

  const signatureHeader = source.signatureHeader || GRAFANA_SIGNATURE_HEADER;
  const signature = headerValue(headers, signatureHeader);
  if (!signature) return { ok: false, error: 'missing_signature' };

  let signed = body;
  if (source.timestampHeader) {
    const timestamp = headerValue(headers, source.timestampHeader);
    if (!timestamp || !/^\d{1,12}$/.test(String(timestamp))) {
      return { ok: false, error: 'missing_timestamp' };
    }
    if (Math.abs(Math.floor(now / 1000) - Number(timestamp)) > SKEW_SECONDS) {
      return { ok: false, error: 'stale_timestamp' };
    }
    signed = `${timestamp}:${body}`;
  }

  const expected = createHmac('sha256', source.secret).update(signed, 'utf8').digest('hex');
  const provided = String(signature).trim().toLowerCase();
  return safeEqualString(expected, provided) ? { ok: true } : { ok: false, error: 'bad_signature' };
}
