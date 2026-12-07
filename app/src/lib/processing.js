import { createHash } from 'node:crypto';
import * as repo from './repo';

// Derive a stable fingerprint from source policy + service/asset + environment +
// signal class. Prefer an explicit deduplicationKey from the sender, else a
// composite of the structured fields. Hash to a short stable id.
export function fingerprintFor(event) {
  const basis = event.deduplicationKey
    ? `dk:${event.source}:${event.deduplicationKey}`
    : `${event.source}|${event.assetId}|${event.environment}|${event.signalType}`;
  return createHash('sha256').update(basis, 'utf8').digest('hex').slice(0, 32);
}

// Pure-ish processor: given a normalised event, create or update the correlation.
// Idempotency is enforced by the caller (intake) so a given eventId is processed once.
export async function processEvent(event) {
  const fingerprint = fingerprintFor(event);
  const now = event.observedAt || new Date().toISOString();
  const isRecovery = event.status === 'recovered' || event.status === 'resolved';

  const existing = await repo.getCorrelation(fingerprint);
  if (existing) {
    const eventTime = event.observedAt || now;
    const lastSeen = existing.lastSeen || existing.firstSeen || '';
    // Recovery always marks recovered. An OPEN event only re-opens if it is newer
    // than the last seen time; a late/stale open must NOT reopen a recovered incident.
    let nextState = existing.state;
    if (isRecovery) {
      nextState = 'recovered';
    } else if (existing.state === 'recovered') {
      nextState = eventTime > lastSeen ? 'open' : 'recovered';
    }
    const updated = {
      ...existing,
      occurrenceCount: (existing.occurrenceCount || 0) + 1,
      lastSeen: eventTime > lastSeen ? eventTime : lastSeen,
      version: (existing.version || 0) + 1,
      state: nextState,
    };
    await repo.putCorrelation(updated);
    return { fingerprint, occurrenceCount: updated.occurrenceCount, state: updated.state, correlation: updated };
  }

  const created = {
    fingerprint,
    // incidentKey is attached during routing (G5).
    incidentKey: null,
    occurrenceCount: 1,
    firstSeen: now,
    lastSeen: now,
    state: isRecovery ? 'recovered' : 'open',
    version: 0,
    sample: {
      assetId: event.assetId,
      environment: event.environment,
      signalType: event.signalType,
      severity: event.severity,
    },
  };
  await repo.putCorrelation(created);
  return { fingerprint, occurrenceCount: 1, state: created.state, correlation: created };
}
