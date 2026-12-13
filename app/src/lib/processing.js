import { createHash } from 'node:crypto';
import * as repo from './repo';
import { applyEventToCorrelation } from './correlation.mjs';

// Derive a stable fingerprint from source policy + service/asset + environment +
// signal class. Prefer an explicit deduplicationKey from the sender, else a
// composite of the structured fields. Hash to a short stable id.
export function fingerprintFor(event) {
  const basis = event.deduplicationKey
    ? `dk:${event.source}:${event.deduplicationKey}`
    : `${event.source}|${event.assetId}|${event.environment}|${event.signalType}`;
  return createHash('sha256').update(basis, 'utf8').digest('hex').slice(0, 32);
}

// Correlate a normalised event into its current episode (see correlation.mjs
// for episode semantics: recovery closes an episode, a newer failure after
// recovery starts a new one, recovery-first is a heartbeat). Idempotency is
// enforced by the caller (intake) so a given eventId is processed once.
export async function processEvent(event) {
  const fingerprint = fingerprintFor(event);
  const existing = await repo.getCorrelation(fingerprint);
  const correlation = applyEventToCorrelation(existing || null, event, fingerprint);
  await repo.putCorrelation(correlation);
  return { fingerprint, occurrenceCount: correlation.occurrenceCount, state: correlation.state, correlation };
}
