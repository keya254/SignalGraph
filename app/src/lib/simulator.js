import { ensureSource, listIncidents } from './repo';
import { canonicalPrefix, computeSignature } from './signing';
import { handleIntake } from './intake';
import { ensureSmartAdDemo } from './smartAdDemo';
import {
  AD_SCHEDULES,
  CAMPAIGN_APP,
  DOWN_SCREENS,
  REVIEW_CRITERIA,
  PLAYOUT_SCHEDULER,
  SCREENS,
  recoveryCounterPatch,
  scheduleTotals,
  screenById,
} from './smartAdData.mjs';

// Server-side simulator: builds signed events and runs them through the SAME
// intake pipeline the web trigger uses (signature verify, dedup, correlate,
// route, evidence). SmartAd scenarios send one event per failing asset, so
// each incident describes only what that asset's own signal proves.

function screenEvidence(screenId, { recovered = false } = {}) {
  const screen = screenById(screenId) || { id: screenId, location: screenId };
  const ads = AD_SCHEDULES[screenId] || [];
  const totals = scheduleTotals(ads);
  return {
    demo: true,
    company: 'SmartAd',
    scenario: recovered ? 'smartad-screens-recovery' : 'smartad-screens-down',
    scenarioLabel: recovered
      ? `Screens restored — ${screen.location}`
      : `Screen dark — ${screen.location}`,
    failureLayer: 'screen',
    screenLocation: screen.location,
    heartbeatAgeMinutes: recovered ? 0 : 14,
    expectedPlaysToday: totals.expectedPlaysToday,
    playsConfirmedToday: recovered ? totals.expectedPlaysToday : 0,
    billingExposure: totals.exposureKES,
    currency: 'KES',
    affectedClients: totals.clients,
    adSchedule: ads,
    health: recovered ? 'healthy' : 'down',
    note: 'Synthetic SmartAd demo data. Ads listed are scheduled on THIS screen today; a dark screen does not take other screens or the campaign app down.',
  };
}

function screenEvent(screenId, { recovered = false } = {}) {
  const screen = screenById(screenId) || { location: screenId };
  return {
    source: 'simulator',
    signalType: 'screen_heartbeat',
    assetId: screenId,
    environment: 'production',
    deduplicationKey: `smartad:${screenId}:heartbeat`,
    status: recovered ? 'recovered' : 'open',
    severity: recovered ? 'low' : 'high',
    summary: recovered
      ? `Recovered: ${screenId} (${screen.location}) heartbeat and proof-of-play resumed`
      : `${screenId} (${screen.location}) dark: no player heartbeat for 14 minutes, proof-of-play counters stalled`,
    evidence: screenEvidence(screenId, { recovered }),
  };
}

const APP_SCENARIOS = {
  'smartad-campaign-app-error': {
    assetId: CAMPAIGN_APP,
    signalType: 'application_errors',
    severity: 'high',
    deduplicationKey: 'smartad:campaign-app:errors',
    summary: 'Campaign submission API returning HTTP 500s — advertisers cannot submit or pay',
    evidence: {
      demo: true,
      company: 'SmartAd',
      scenario: 'smartad-campaign-app-error',
      scenarioLabel: 'Campaign app submission errors',
      failureLayer: 'campaign-app',
      health: 'degraded',
      submissionErrorRatePercent: 38,
      failedSubmissionsLastHour: 64,
      pendingApplications: 17,
      oldestApplicationMinutes: 145,
      note: 'Synthetic SmartAd demo data. Screens keep playing the current playlist; only submissions/payments and review intake are affected.',
    },
  },
  'smartad-review-backlog': {
    assetId: CAMPAIGN_APP,
    signalType: 'review_backlog',
    severity: 'medium',
    deduplicationKey: 'smartad:campaign-app:review-backlog',
    summary: '17 campaign applications waiting on review — oldest waiting 145 minutes (SLA 120)',
    evidence: {
      demo: true,
      company: 'SmartAd',
      scenario: 'smartad-review-backlog',
      scenarioLabel: 'Campaign review backlog',
      failureLayer: 'campaign-review',
      health: 'degraded',
      pendingApplications: 17,
      oldestApplicationMinutes: 145,
      applicationsAwaitingInfo: 4,
      reviewCriteria: REVIEW_CRITERIA,
      note: 'Synthetic SmartAd demo data. Reviewers approve applications meeting criteria, or deny with the specific reason so the customer can fix and resubmit.',
    },
  },
  'smartad-scheduler-error': {
    assetId: PLAYOUT_SCHEDULER,
    signalType: 'scheduler_errors',
    severity: 'high',
    deduplicationKey: 'smartad:playout-scheduler:errors',
    summary: 'Playout scheduler failing to push playlists — screens may be playing stale content',
    evidence: {
      demo: true,
      company: 'SmartAd',
      scenario: 'smartad-scheduler-error',
      scenarioLabel: 'Playout scheduler errors',
      failureLayer: 'scheduler',
      health: 'degraded',
      screensWithoutNewPlaylist: 20,
      note: 'Synthetic SmartAd demo data. Screens themselves report via monitoring hardware; scheduler push failures are checked per screen in the impact assessment.',
    },
  },
};

export async function simulate(scenario = 'outage') {
  const source = await ensureSource('simulator');
  const now = Date.now();
  const ts = new Date().toISOString();

  const sendOne = async (event) => {
    const body = JSON.stringify(event);
    const tsSeconds = String(Math.floor(Date.now() / 1000));
    const prefix = canonicalPrefix({
      method: 'POST',
      source: 'simulator',
      eventId: event.eventId,
      keyId: source.keyId,
      timestamp: tsSeconds,
    });
    const signature = computeSignature(source.secret, prefix, body);
    return handleIntake({
      method: 'POST',
      headers: {
        'x-sg-source': 'simulator',
        'x-sg-event': event.eventId,
        'x-sg-key-id': source.keyId,
        'x-sg-timestamp': tsSeconds,
        'x-sg-signature': signature,
      },
      body,
    });
  };

  const withIds = (event, tag) => ({
    ...event,
    source: 'simulator',
    environment: event.environment || 'production',
    eventId: `sim-${tag}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    observedAt: event.observedAt || ts,
  });

  if (String(scenario).startsWith('smartad-')) {
    const seed = await ensureSmartAdDemo();
    const isRecovery = String(scenario).endsWith('-recovery');
    const baseName = isRecovery ? scenario.slice(0, -'-recovery'.length) : scenario;

    // Healthy fleet report: every screen WITHOUT an active incident sends a
    // healthy heartbeat. Recovery-first correlations are heartbeat-only, so
    // never-incident screens turn green in the fleet view WITHOUT creating
    // Jira issues. Screens currently down are skipped, never falsely healed.
    if (baseName === 'smartad-screens-healthy') {
      const activeAssets = new Set(
        ((await listIncidents().catch(() => [])) || [])
          .filter((i) => i && i.state && i.state !== 'recovered')
          .map((i) => i.assetId)
      );
      const results = [];
      const skipped = [];
      for (const screen of SCREENS) {
        if (activeAssets.has(screen.id)) {
          skipped.push(screen.id);
          continue;
        }
        results.push(
          await sendOne(withIds(screenEvent(screen.id, { recovered: true }), `smartad-${screen.id}-healthy`))
        );
      }
      return { demo: true, company: 'SmartAd', scenario, seeded: seed.assets.length, reported: results.length, skipped, results };
    }

    if (baseName === 'smartad-screens-down') {
      const results = [];
      for (const screenId of DOWN_SCREENS) {
        results.push(await sendOne(withIds(screenEvent(screenId, { recovered: isRecovery }), `smartad-${screenId}-down`)));
      }
      return { demo: true, company: 'SmartAd', scenario, seeded: seed.assets.length, results };
    }

    const spec = APP_SCENARIOS[baseName];
    if (!spec) return { error: `unknown_scenario:${scenario}`, seeded: seed.assets.length };
    const result = await sendOne(
      withIds(
        {
          signalType: spec.signalType,
          assetId: spec.assetId,
          environment: 'production',
          deduplicationKey: spec.deduplicationKey,
          status: isRecovery ? 'recovered' : 'open',
          severity: isRecovery ? 'low' : spec.severity,
          summary: isRecovery ? `Recovered: ${spec.summary}` : spec.summary,
          evidence: {
            ...spec.evidence,
            ...(isRecovery ? recoveryCounterPatch(spec.evidence) : {}),
            scenario: isRecovery ? `${baseName}-recovery` : baseName,
            health: isRecovery ? 'healthy' : spec.evidence.health || 'degraded',
          },
        },
        `${baseName}-${isRecovery ? 'rec' : 'open'}`
      )
    );
    return { demo: true, company: 'SmartAd', scenario, seeded: seed.assets.length, result };
  }

  const base = {
    source: 'simulator',
    signalType: 'application_outage',
    assetId: 'payments-api-prod',
    environment: 'production',
    deduplicationKey: 'payments-api-http',
  };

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
