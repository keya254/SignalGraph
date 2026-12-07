import * as repo from './repo';
import { ensureWaterRoutingRules } from './routingConfig';
import { DEMO_PROJECT_KEY, runbookPageFor } from './demoConfig.mjs';

// AquaFlow synthetic smart-water utility. Software + hardware departments:
// smart meters -> field hardware -> IoT gateway -> ingestion -> readings ->
// consumption -> billing -> invoices -> tenant ledger/care -> mobile/web.
// Payment processing is a separate path.
export const WATER_DEMO_PROJECT = DEMO_PROJECT_KEY;
const METER = 'aquaflow-meter-cohort-7';
const HARDWARE = 'aquaflow-field-hardware';
const GATEWAY = 'aquaflow-iot-gateway';
const INGEST = 'aquaflow-ingestion-api';
const READINGS = 'aquaflow-readings-store';
const CONSUMPTION = 'aquaflow-consumption-calc';
const BILLING = 'aquaflow-billing-run';
const INVOICE = 'aquaflow-invoice-delivery';
const LEDGER = 'aquaflow-tenant-ledger';
const CARE = 'aquaflow-customer-care';
const MOBILE = 'aquaflow-mobile-app';
const WEB = 'aquaflow-web-portal';
const PAYMENTS = 'aquaflow-payment-processor';

const after = (index) => [HARDWARE, GATEWAY, INGEST, READINGS, CONSUMPTION, BILLING, INVOICE, LEDGER, CARE, MOBILE, WEB].slice(index);

export const WATER_LAYERS = [
  { externalId: METER, teamRef: 'Meter Operations', criticality: 'high', runbookPageId: runbookPageFor(METER), impactedServices: after(0) },
  { externalId: HARDWARE, teamRef: 'Field Hardware', criticality: 'high', runbookPageId: runbookPageFor(HARDWARE), impactedServices: after(1) },
  { externalId: GATEWAY, teamRef: 'IoT Connectivity', criticality: 'high', runbookPageId: runbookPageFor(GATEWAY), impactedServices: after(2) },
  { externalId: INGEST, teamRef: 'Platform Ingestion', criticality: 'high', runbookPageId: runbookPageFor(INGEST), impactedServices: after(3) },
  { externalId: READINGS, teamRef: 'Platform Data', criticality: 'high', runbookPageId: runbookPageFor(READINGS), impactedServices: after(4) },
  { externalId: CONSUMPTION, teamRef: 'Billing Platform', criticality: 'medium', runbookPageId: runbookPageFor(CONSUMPTION), impactedServices: after(5) },
  { externalId: BILLING, teamRef: 'Billing Operations', criticality: 'high', runbookPageId: runbookPageFor(BILLING), impactedServices: after(6) },
  { externalId: INVOICE, teamRef: 'Billing Communications', criticality: 'medium', runbookPageId: runbookPageFor(INVOICE), impactedServices: after(7) },
  { externalId: LEDGER, teamRef: 'Customer Accounts', criticality: 'high', runbookPageId: runbookPageFor(LEDGER), impactedServices: after(8) },
  { externalId: CARE, teamRef: 'Customer Care', criticality: 'medium', runbookPageId: runbookPageFor(CARE), impactedServices: [MOBILE, WEB] },
  { externalId: MOBILE, teamRef: 'Mobile App', criticality: 'medium', runbookPageId: runbookPageFor(MOBILE), impactedServices: [] },
  { externalId: WEB, teamRef: 'Web Portal', criticality: 'medium', runbookPageId: runbookPageFor(WEB), impactedServices: [] },
  {
    externalId: PAYMENTS,
    teamRef: 'Payments Operations',
    criticality: 'high',
    runbookPageId: runbookPageFor(PAYMENTS),
    // Separate payment path; deliberately does not include the meter chain.
    impactedServices: [LEDGER, CARE, MOBILE, WEB],
  },
];

// Idempotent, overwrite-on-seed AquaFlow mapping. Kept explicit so the demo can
// be repaired after edits without touching non-AquaFlow assets.
export async function ensureWaterDemo(actorAccountId) {
  const now = new Date().toISOString();
  const seeded = [];
  for (const layer of WATER_LAYERS) {
    const existing = await repo.getAsset(layer.externalId);
    const record = {
      environment: 'production',
      ownerAccountId: null,
      ...(existing || {}),
      ...layer,
      projectKey: WATER_DEMO_PROJECT,
      demo: true,
      company: 'AquaFlow',
      verifiedAt: now,
    };
    await repo.putAsset(record);
    seeded.push(layer.externalId);
  }
  const routing = await ensureWaterRoutingRules(actorAccountId);
  return { demo: true, company: 'AquaFlow', projectKey: WATER_DEMO_PROJECT, assets: seeded, rules: routing.rules.length };
}
