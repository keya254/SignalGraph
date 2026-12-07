import { canonicalPrefix, computeSignature } from './signer.js';

// Verifies the gateway signer matches the Forge-side contract (app/src/lib/signing.js).
const fixture = {
  method: 'POST',
  source: 'simulator',
  eventId: 'evt-1',
  keyId: 'k1',
  timestamp: '1710000000',
  secret: Buffer.from('test-secret').toString('base64'),
  body: '{"hello":"world"}',
};
const prefix = canonicalPrefix(fixture);
const sig = computeSignature(fixture.secret, prefix, fixture.body);
const expectedPrefix = 'v1\nPOST\nsimulator\nevt-1\nk1\n1710000000\n';
if (prefix !== expectedPrefix) {
  console.error('PREFIX_MISMATCH');
  console.error(JSON.stringify(prefix));
  process.exit(1);
}
if (!/^[0-9a-f]{64}$/.test(sig)) {
  console.error('BAD_SIG_FORMAT');
  process.exit(1);
}
console.log(JSON.stringify({ ok: true, prefix, signature: sig }));
