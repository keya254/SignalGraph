import { loadConfig, env, requiredEnv } from './config.js';
import { deliverEvent } from './deliver.js';
import { checkHttpHealth } from './monitors/http_health.js';
import { checkDependencyVersions } from './monitors/dependency_version.js';
import { checkSecurityScan } from './monitors/security_scan.js';

const CHECKERS = {
  http_health: checkHttpHealth,
  dependency_version: checkDependencyVersions,
  security_scan: checkSecurityScan,
};

function log(level, msg, extra = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...extra });
  if (level === 'error') console.error(line);
  else console.log(line);
}

function buildEvent(monitor, result) {
  const now = new Date().toISOString();
  const dedup = `${monitor.type}:${monitor.assetId}:${monitor.environment}:${monitor.id}`;
  // eventId is unique per observation so distinct observations count; the deduplicationKey
  // (fingerprint basis on the Forge side) collapses them into one incident.
  const eventId = `${monitor.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    eventId,
    source: process.env.SG_SOURCE_ID,
    signalType: monitor.type,
    assetId: monitor.assetId,
    environment: monitor.environment || 'production',
    status: result.status,
    severity: result.severity,
    summary: result.summary,
    observedAt: now,
    deduplicationKey: dedup,
    evidence: result.evidence || undefined,
  };
}

async function runMonitor(monitor, deliveryCfg) {
  const checker = CHECKERS[monitor.type];
  if (!checker) {
    log('error', 'unknown_monitor_type', { id: monitor.id, type: monitor.type });
    return;
  }
  try {
    const result = await checker(monitor);
    const event = buildEvent(monitor, result);
    const delivered = await deliverEvent(deliveryCfg, event);
    log(delivered.ok ? 'info' : 'error', 'monitor_result', {
      id: monitor.id,
      type: monitor.type,
      assetId: monitor.assetId,
      status: result.status,
      severity: result.severity,
      deliveryStatus: delivered.status,
      incidentKey: delivered.body && delivered.body.incidentKey,
      accepted: delivered.body && delivered.body.status,
    });
  } catch (e) {
    log('error', 'monitor_error', { id: monitor.id, type: monitor.type, error: String(e) });
  }
}

async function main() {
  const configPath = env('SG_CONFIG_PATH', '/app/config/monitors.json');
  const intakeUrl = requiredEnv('SG_INTAKE_URL');
  const source = requiredEnv('SG_SOURCE_ID');
  const keyId = requiredEnv('SG_KEY_ID');
  const secret = requiredEnv('SG_SECRET_BASE64');
  const deliveryCfg = { intakeUrl, source, keyId, secret };

  const config = loadConfig(configPath);
  const monitors = config.monitors || [];
  if (monitors.length === 0) {
    log('error', 'no_monitors_configured', { configPath });
    process.exit(1);
  }

  log('info', 'gateway_start', { monitors: monitors.length, configPath, source });

  // Schedule each monitor independently.
  for (const monitor of monitors) {
    const intervalMs = Math.max(15000, Number(monitor.intervalSeconds || 60) * 1000);
    const tick = () => runMonitor(monitor, deliveryCfg);
    // Run immediately, then on interval.
    tick();
    setInterval(tick, intervalMs);
  }
}

main().catch((e) => {
  log('error', 'fatal', { error: String(e && e.stack ? e.stack : e) });
  process.exit(1);
});
