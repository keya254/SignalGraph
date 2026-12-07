import { ensureSource } from './repo';
import { canonicalPrefix, computeSignature } from './signing';
import { handleIntake } from './intake';

// Server-side simulator: builds a signed event and runs it through the SAME intake
// pipeline the web trigger uses (signature verify, dedup, correlate, route, evidence).
// This lets judges demo end-to-end from the app with no laptop/CLI.
export async function simulate(scenario = 'outage') {
  const source = await ensureSource('simulator');
  const base = {
    source: 'simulator',
    signalType: 'application_outage',
    assetId: 'payments-api-prod',
    environment: 'production',
    deduplicationKey: 'payments-api-http',
  };

  const sendOne = async (event) => {
    const body = JSON.stringify(event);
    const ts = String(Math.floor(Date.now() / 1000));
    const prefix = canonicalPrefix({
      method: 'POST',
      source: 'simulator',
      eventId: event.eventId,
      keyId: source.keyId,
      timestamp: ts,
    });
    const signature = computeSignature(source.secret, prefix, body);
    return handleIntake({
      method: 'POST',
      headers: {
        'x-sg-source': 'simulator',
        'x-sg-event': event.eventId,
        'x-sg-key-id': source.keyId,
        'x-sg-timestamp': ts,
        'x-sg-signature': signature,
      },
      body,
    });
  };

  const now = Date.now();
  const ts = new Date().toISOString();

  if (scenario === 'recovery') {
    return sendOne({ ...base, eventId: `sim-rec-${now}`, status: 'recovered', severity: 'critical', summary: 'recovered', observedAt: ts });
  }

  if (scenario === 'duplicates') {
    const results = [];
    for (let i = 0; i < 5; i += 1) {
      results.push(await sendOne({ ...base, eventId: `sim-dup-${now}-${i}`, status: 'open', severity: 'critical', summary: 'HTTP 503', observedAt: ts }));
    }
    return { sent: results.length, last: results[results.length - 1] };
  }

  return sendOne({ ...base, eventId: `sim-out-${now}`, status: 'open', severity: 'critical', summary: 'HTTP 503 observed', observedAt: ts });
}
