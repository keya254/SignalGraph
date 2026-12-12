import { ensureSource } from './repo';
import { canonicalPrefix, computeSignature } from './signing';
import { handleIntake } from './intake';
import { ensureWaterDemo } from './waterDemo';

const WATER_SCOPE = {
  demo: true,
  company: 'AquaFlow',
  affectedMeters: 1240,
  affectedBuildings: 38,
  affectedAccounts: 1180,
  billingExposure: 42300,
  currency: 'USD',
  note: 'AquaFlow synthetic demo data. Inferred exposure, not observed causality.',
};

const WATER_SPECS = {
  'water-meter-outage': {
    assetId: 'aquaflow-meter-cohort-7',
    signalType: 'device_telemetry',
    severity: 'high',
    deduplicationKey: 'aquaflow:meter-cohort-7:heartbeat',
    summary: 'AquaFlow meter cohort 7 offline: no readings received',
    evidence: { ...WATER_SCOPE, scenario: 'water-meter-outage', scenarioLabel: 'AquaFlow lost meter cohort', failureLayer: 'meters', readingsAgeMinutes: 95, health: 'down' },
  },
  'water-hardware-fault': {
    assetId: 'aquaflow-field-hardware',
    signalType: 'hardware_health',
    severity: 'high',
    deduplicationKey: 'aquaflow:field-hardware:health',
    summary: 'AquaFlow field gateway hardware degraded',
    evidence: { ...WATER_SCOPE, scenario: 'water-hardware-fault', scenarioLabel: 'AquaFlow field hardware fault', failureLayer: 'hardware', readingsAgeMinutes: 60, health: 'degraded' },
  },
  'water-iot-gateway-outage': {
    assetId: 'aquaflow-iot-gateway',
    signalType: 'connectivity',
    severity: 'high',
    deduplicationKey: 'aquaflow:iot-gateway:connectivity',
    summary: 'AquaFlow IoT gateway unreachable for 12 minutes',
    evidence: { ...WATER_SCOPE, scenario: 'water-iot-gateway-outage', scenarioLabel: 'AquaFlow IoT gateway outage', failureLayer: 'iot', staleMinutes: 12, health: 'down' },
  },
  'water-stale-readings': {
    assetId: 'aquaflow-readings-store',
    signalType: 'data_freshness',
    severity: 'medium',
    deduplicationKey: 'aquaflow:readings-store:freshness',
    summary: 'AquaFlow readings store stale: last valid reading 95m ago',
    evidence: { ...WATER_SCOPE, scenario: 'water-stale-readings', scenarioLabel: 'AquaFlow stale readings', failureLayer: 'readings', staleMinutes: 95, health: 'degraded' },
  },
  'water-ingestion-error': {
    assetId: 'aquaflow-ingestion-api',
    signalType: 'ingestion_errors',
    severity: 'high',
    deduplicationKey: 'aquaflow:ingestion-api:errors',
    summary: 'AquaFlow ingestion API rejecting 18% of meter readings',
    evidence: { ...WATER_SCOPE, scenario: 'water-ingestion-error', scenarioLabel: 'AquaFlow ingestion errors', failureLayer: 'ingestion', rejectedPercent: 18, health: 'degraded' },
  },
  'water-billing-rejections': {
    assetId: 'aquaflow-billing-run',
    signalType: 'billing_rejections',
    severity: 'high',
    deduplicationKey: 'aquaflow:billing-run:rejections',
    summary: 'AquaFlow billing run rejected 1,180 accounts for missing readings',
    evidence: { ...WATER_SCOPE, scenario: 'water-billing-rejections', scenarioLabel: 'AquaFlow billing run rejections', failureLayer: 'billing', rejectedAccounts: 1180, health: 'degraded' },
  },
  'water-invoice-delay': {
    assetId: 'aquaflow-invoice-delivery',
    signalType: 'invoice_delay',
    severity: 'medium',
    deduplicationKey: 'aquaflow:invoice-delivery:delay',
    summary: 'AquaFlow invoice delivery delayed for 1,180 accounts',
    evidence: { ...WATER_SCOPE, scenario: 'water-invoice-delay', scenarioLabel: 'AquaFlow delayed invoices', failureLayer: 'invoices', delayedInvoices: 1180, health: 'degraded' },
  },
  'water-mobile-error': {
    assetId: 'aquaflow-mobile-app',
    signalType: 'app_errors',
    severity: 'medium',
    deduplicationKey: 'aquaflow:mobile-app:errors',
    summary: 'AquaFlow mobile app showing stale usage/readings',
    evidence: { demo: true, company: 'AquaFlow', scenario: 'water-mobile-error', scenarioLabel: 'AquaFlow mobile app issue', failureLayer: 'mobile', affectedUsers: 640, health: 'degraded', note: 'Mobile app path only — meter ingestion and billing are not implicated by this signal.' },
  },
  'water-web-error': {
    assetId: 'aquaflow-web-portal',
    signalType: 'app_errors',
    severity: 'medium',
    deduplicationKey: 'aquaflow:web-portal:errors',
    summary: 'AquaFlow web portal returning stale usage data',
    evidence: { demo: true, company: 'AquaFlow', scenario: 'water-web-error', scenarioLabel: 'AquaFlow web portal issue', failureLayer: 'web', affectedUsers: 880, health: 'degraded', note: 'Web portal path only — meter ingestion and billing are not implicated by this signal.' },
  },
  'water-payment-failures': {
    assetId: 'aquaflow-payment-processor',
    signalType: 'payment_outcomes',
    severity: 'high',
    deduplicationKey: 'aquaflow:payment-processor:settlement',
    summary: 'AquaFlow payment settlement delay: 42 declined authorizations',
    evidence: {
      demo: true,
      company: 'AquaFlow',
      scenario: 'water-payment-failures',
      scenarioLabel: 'AquaFlow payment settlement delay',
      failureLayer: 'payments',
      health: 'degraded',
      declinedPayments: 42,
      settlementDelayMinutes: 120,
      currency: 'USD',
      note: 'Separate AquaFlow payment path. This does not prove the meter-data outage caused the declines or tenant non-payment.',
    },
  },
};

// Server-side simulator: builds a signed event and runs it through the SAME intake
// pipeline the web trigger uses (signature verify, dedup, correlate, route, evidence).
// This lets judges demo end-to-end from the app with no laptop/CLI.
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

  if (String(scenario).startsWith('water-')) {
    const seed = await ensureWaterDemo();
    const recovery = String(scenario).endsWith('-recovery');
    const name = recovery ? scenario.slice(0, -'-recovery'.length) : scenario;
    const spec = WATER_SPECS[name];
    if (!spec) return { error: `unknown_scenario:${scenario}`, seeded: seed };

    const status = recovery ? 'recovered' : 'open';
    const event = {
      source: 'simulator',
      signalType: spec.signalType,
      assetId: spec.assetId,
      environment: 'production',
      deduplicationKey: spec.deduplicationKey,
      eventId: `sim-${name}-${recovery ? 'rec' : 'open'}-${now}-${Math.random().toString(36).slice(2, 8)}`,
      status,
      severity: recovery ? 'low' : spec.severity,
      summary: recovery ? `Recovered: ${spec.summary}` : spec.summary,
      observedAt: ts,
      evidence: { ...spec.evidence, status, demo: true, health: recovery ? 'healthy' : spec.evidence.health || 'degraded' },
    };
    const result = await sendOne(event);
    return { demo: true, scenario, seeded: seed.assets.length, event, result };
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
