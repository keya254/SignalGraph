import { createHmac } from 'node:crypto';

// Must match app/src/lib/signing.js exactly.
export function canonicalPrefix({ method, source, eventId, keyId, timestamp }) {
  return `v1\n${method}\n${source}\n${eventId}\n${keyId}\n${timestamp}\n`;
}

export function computeSignature(secretBase64, prefix, body) {
  return createHmac('sha256', Buffer.from(secretBase64, 'base64'))
    .update(prefix, 'utf8')
    .update(body, 'utf8')
    .digest('hex');
}

export function signEvent({ source, eventId, keyId, secret, body, timestamp, method = 'POST' }) {
  const prefix = canonicalPrefix({ method, source, eventId, keyId, timestamp });
  return computeSignature(secret, prefix, body);
}
