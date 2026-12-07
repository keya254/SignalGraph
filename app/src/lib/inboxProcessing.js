import * as repo from './repo';
import { processEvent } from './processing';
import { routeIncident } from './routing';

export const MAX_ATTEMPTS = 5;

// Process a durably-accepted inbox record exactly once per stage. Correlation is
// persisted to the inbox before routing so a Jira timeout/retry does not double
// count occurrences. Shared by inline intake and the scheduled reconciler.
export async function processInboxRecord(record) {
  let fingerprint = record.fingerprint;
  let processed;

  if (record.stage === 'correlated' && fingerprint) {
    const correlation = await repo.getCorrelation(fingerprint);
    if (!correlation) throw new Error('correlation_missing');
    processed = {
      fingerprint,
      correlation,
      occurrenceCount: correlation.occurrenceCount,
      state: correlation.state,
    };
  } else {
    processed = await processEvent(record.event);
    fingerprint = processed.fingerprint;
    await repo.updateInbox(record.sourceId, record.eventId, {
      stage: 'correlated',
      fingerprint,
    });
  }

  const incident = await routeIncident(record.event, processed.correlation);
  await repo.updateInbox(record.sourceId, record.eventId, {
    processed: true,
    status: 'processed',
    stage: 'done',
    fingerprint,
    incidentKey: incident && incident.key,
    processedAt: new Date().toISOString(),
    lastError: null,
  });
  return { processed, incident };
}

// Process a claimed inbox record, recording failure/dead-letter state. Never throws.
export async function processClaimed(record) {
  try {
    const out = await processInboxRecord(record);
    return { ok: true, ...out };
  } catch (e) {
    const lastError = String((e && e.message) || e).slice(0, 300);
    const attempts = record.attempts || 1;
    const deadLetter = attempts >= MAX_ATTEMPTS;
    await repo.updateInbox(record.sourceId, record.eventId, {
      status: deadLetter ? 'dead_letter' : 'failed',
      lastError,
      failedAt: new Date().toISOString(),
    });
    console.error('[inbox] processing_failed', record.eventId, `attempt=${attempts}`, lastError);
    return { ok: false, error: lastError, deadLetter, attempts };
  }
}
