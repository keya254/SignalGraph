import { createHmac, timingSafeEqual } from 'node:crypto';

// Canonical signing prefix from the handbook (§11.7). The exact UTF-8 JSON body is
// appended AFTER this prefix when computing the HMAC. Order matters and must match
// the sender exactly.
export function canonicalPrefix({ method, source, eventId, keyId, timestamp }) {
  return `v1\n${method}\n${source}\n${eventId}\n${keyId}\n${timestamp}\n`;
}

export function computeSignature(secretBase64, prefix, body) {
  return createHmac('sha256', Buffer.from(secretBase64, 'base64'))
    .update(prefix, 'utf8')
    .update(body, 'utf8')
    .digest('hex');
}

// Convenience signer used by the simulator and tests.
export function signEvent({ source, eventId, keyId, secret, body, timestamp, method = 'POST' }) {
  const prefix = canonicalPrefix({ method, source, eventId, keyId, timestamp });
  return computeSignature(secret, prefix, body);
}

// Constant-time comparison of two lowercase hex strings.
export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}
