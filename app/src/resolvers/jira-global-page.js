import Resolver from '@forge/resolver';
import { runAllProbes } from '../lib/probes';
import { getDashboard } from '../lib/repo';
import { simulate } from '../lib/simulator';
import { ensureSmartAdDemo } from '../lib/smartAdDemo';
import { ensureSmartAdRoutingRules, getRoutingConfig, saveRoutingConfigText } from '../lib/routingConfig';
import { getProcessingHealth } from '../lib/reconcile';
import { currentUserCanAdminister, currentUserCanViewIssue, requireAdmin } from '../lib/authz';
import { getOverview } from '../lib/overview';
import {
  createSource,
  deleteMapping,
  getIntakeInfo,
  listMappings,
  listSourcesSafe,
  revokeSource,
  rotateSource,
  saveMapping,
  sendSignedTestEvent,
} from '../lib/sources';

const resolver = new Resolver();

function payload(req) {
  return (req && req.payload) || {};
}

function actor(req) {
  return (req && req.context && req.context.accountId) || null;
}

resolver.define('getText', () => 'SignalGraph');
resolver.define('runDiagnostics', async () => runAllProbes());
resolver.define('getDashboard', async () => getDashboard());
// Operations overview (KPIs, fleet, compact incident cards) with the same
// per-issue visibility filtering as the project-page landing view.
resolver.define('getOperationsOverview', async () =>
  getOverview({ canView: (key) => currentUserCanViewIssue(key) })
);
resolver.define('simulateEvent', async (req) => simulate(payload(req).scenario || 'outage'));
resolver.define('seedSmartAdDemo', async (req) => ensureSmartAdDemo(actor(req)));
resolver.define('seedWaterDemo', async (req) => ensureSmartAdDemo(actor(req)));

// ---- Routing rules (admin-only) -------------------------------------------
resolver.define('getRoutingRules', async () => {
  await requireAdmin();
  return getRoutingConfig();
});
resolver.define('saveRoutingRules', async (req) => {
  await requireAdmin();
  return saveRoutingConfigText(payload(req).text, actor(req));
});
resolver.define('loadSmartAdDemoRules', async (req) => {
  return ensureSmartAdRoutingRules(actor(req));
});
resolver.define('loadWaterDemoRules', async (req) => {
  await requireAdmin();
  return ensureSmartAdRoutingRules(actor(req));
});

// ---- Admin onboarding (admin-only) ----------------------------------------
resolver.define('getAdminData', async () => {
  if (!(await currentUserCanAdminister())) return { isAdmin: false };
  const [sources, mappings, intake, processing] = await Promise.all([
    listSourcesSafe(),
    listMappings(),
    getIntakeInfo(),
    getProcessingHealth(),
  ]);
  return { isAdmin: true, sources, mappings, intake, processing };
});

resolver.define('getIntakeInfo', async () => {
  if (!(await currentUserCanAdminister())) return { error: 'Administrator required.' };
  return getIntakeInfo();
});

resolver.define('createSource', async (req) => {
  await requireAdmin();
  return createSource(payload(req), actor(req));
});

resolver.define('rotateSource', async (req) => {
  await requireAdmin();
  return rotateSource(payload(req).sourceId, actor(req));
});

resolver.define('revokeSource', async (req) => {
  await requireAdmin();
  return revokeSource(payload(req).sourceId, actor(req));
});

resolver.define('saveMapping', async (req) => {
  await requireAdmin();
  return saveMapping(payload(req), actor(req));
});

resolver.define('deleteMapping', async (req) => {
  await requireAdmin();
  return deleteMapping(payload(req).externalId, actor(req));
});

resolver.define('sendTestEvent', async (req) => {
  await requireAdmin();
  return sendSignedTestEvent(payload(req), actor(req));
});

export const handler = resolver.getDefinitions();
