import * as repo from './repo';
import { processClaimed, MAX_ATTEMPTS } from './inboxProcessing';

const RECONCILE_LIMIT = 50;
const STUCK_AFTER_MS = 10 * 60 * 1000;

// Retry durably-accepted events that inline processing did not finish: failed
// attempts, never-touched accepted events and processing leases that went stale.
export async function reconcileInbox({ limit = RECONCILE_LIMIT, now = Date.now() } = {}) {
  const records = await repo.listInbox();
  const eligible = records
    .filter((r) => !r.processed && r.status !== 'dead_letter')
    .filter((r) => {
      if (r.status === 'processing') return now - (r.claimedAt || 0) >= repo.INBOX_LEASE_MS;
      return true;
    })
    .sort((a, b) => String(a.receivedAt || '').localeCompare(String(b.receivedAt || '')))
    .slice(0, limit);

  const summary = { scanned: records.length, attempted: 0, succeeded: 0, failed: 0, deadLettered: 0 };

  for (const record of eligible) {
    const claimed = await repo.claimInbox(record.sourceId, record.eventId, now);
    if (!claimed) continue;
    summary.attempted += 1;
    const outcome = await processClaimed(claimed);
    if (outcome.ok) {
      summary.succeeded += 1;
      await repo
        .recordSourceDelivery(record.sourceId, { lastStatus: 'processed' })
        .catch(() => {});
    } else {
      summary.failed += 1;
      if (outcome.deadLetter) summary.deadLettered += 1;
      await repo
        .recordSourceDelivery(record.sourceId, {
          lastStatus: outcome.deadLetter ? 'dead_letter' : 'processing_failed',
          delivery: { lastError: String(outcome.error || '').slice(0, 200) },
        })
        .catch(() => {});
    }
  }

  return { ...summary, maxAttempts: MAX_ATTEMPTS };
}

// Operator-facing view of inbox/processing health and stuck/dead-lettered events.
export async function getProcessingHealth({ now = Date.now(), limit = 25 } = {}) {
  const records = await repo.listInbox();
  const counts = { total: records.length, processed: 0, accepted: 0, processing: 0, failed: 0, deadLetter: 0 };
  const stuck = [];

  for (const r of records) {
    if (r.processed) counts.processed += 1;
    if (r.status === 'accepted') counts.accepted += 1;
    else if (r.status === 'processing') counts.processing += 1;
    else if (r.status === 'failed') counts.failed += 1;
    else if (r.status === 'dead_letter') counts.deadLetter += 1;

    if (r.status === 'dead_letter') {
      stuck.push(describe(r, 'dead_letter'));
    } else if (!r.processed && r.status === 'processing' && now - (r.claimedAt || 0) >= STUCK_AFTER_MS) {
      stuck.push(describe(r, 'stuck'));
    }
  }

  stuck.sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || '')));
  return {
    counts,
    stuck: stuck.slice(0, limit),
    maxAttempts: MAX_ATTEMPTS,
    leaseMinutes: Math.round(repo.INBOX_LEASE_MS / 60000),
  };
}

function describe(r, kind) {
  return {
    kind,
    sourceId: r.sourceId,
    eventId: r.eventId,
    status: r.status,
    attempts: r.attempts || 0,
    receivedAt: r.receivedAt || null,
    claimedAt: r.claimedAt || null,
    lastError: r.lastError || null,
  };
}
