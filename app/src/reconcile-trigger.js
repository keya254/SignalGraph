import { reconcileInbox } from './lib/reconcile';

// Scheduled trigger (every 5 minutes): retry durably-accepted events whose inline
// processing failed or was interrupted, and dead-letter repeated failures.
export async function run() {
  try {
    const summary = await reconcileInbox();
    console.log('[reconcile] inbox', JSON.stringify(summary));
    return summary;
  } catch (e) {
    console.error('[reconcile] failed', String(e && e.stack ? e.stack : e));
    throw e;
  }
}
