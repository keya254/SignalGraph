import path from 'node:path';
import { loadConfig, env, envInt, requiredEnv } from './config.js';
import { deliverOnce, backoffDelay } from './deliver.js';
import { Spool } from './spool.js';
import { MonitorState } from './state.js';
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

function buildEvent(monitor, result, source, now) {
  const at = new Date(now).toISOString();
  const dedup = `${monitor.type}:${monitor.assetId}:${monitor.environment}:${monitor.id}`;
  // Unique per observation so distinct observations count; the deduplicationKey
  // collapses them into one incident. Persisted in the spool before delivery so a
  // restart retries the same eventId and Forge answers 200 for the exact retry.
  const eventId = `${monitor.id}-${now}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    eventId,
    source,
    signalType: monitor.type,
    assetId: monitor.assetId,
    environment: monitor.environment || 'production',
    status: result.status,
    severity: result.severity,
    summary: result.summary,
    observedAt: at,
    deduplicationKey: dedup,
    evidence: result.evidence || undefined,
  };
}

const runtime = {
  spool: null,
  state: null,
  delivery: null,
  maxAttempts: 8,
  backoffBaseMs: 1000,
  backoffMaxMs: 5 * 60 * 1000,
  shuttingDown: false,
  draining: false,
};

const running = new Set();

async function drainSpool(now = Date.now()) {
  if (runtime.draining) return { skipped: true };
  runtime.draining = true;
  const summary = { attempted: 0, delivered: 0, retried: 0, deadLettered: 0 };
  try {
    const due = await runtime.spool.due(now);
    for (const record of due) {
      if (runtime.shuttingDown) break;
      summary.attempted += 1;
      const outcome = await deliverOnce(runtime.delivery, record.event);

      if (outcome.ok) {
        await runtime.spool.remove(record.id);
        summary.delivered += 1;
        log('info', 'delivery_ok', {
          monitorId: record.monitorId,
          eventId: record.event.eventId,
          status: outcome.status,
          incidentKey: outcome.body && outcome.body.incidentKey,
        });
        continue;
      }

      const attempts = (record.attempts || 0) + 1;
      const error = outcome.error || `http_${outcome.status}`;
      if (outcome.retryable && attempts < runtime.maxAttempts) {
        const nextAttemptAt = Date.now() + backoffDelay(attempts, {
          baseMs: runtime.backoffBaseMs,
          maxMs: runtime.backoffMaxMs,
        });
        await runtime.spool.update(record.id, { attempts, nextAttemptAt, lastError: error });
        summary.retried += 1;
        log('warn', 'delivery_retry', {
          monitorId: record.monitorId,
          eventId: record.event.eventId,
          attempts,
          nextAttemptAt,
          error,
        });
      } else {
        await runtime.spool.deadLetter(record.id, error, Date.now());
        summary.deadLettered += 1;
        log('error', 'delivery_dead_letter', {
          monitorId: record.monitorId,
          eventId: record.event.eventId,
          attempts,
          error,
        });
      }
    }
  } finally {
    runtime.draining = false;
  }
  return summary;
}

async function runMonitor(monitor) {
  if (runtime.shuttingDown) return;
  if (running.has(monitor.id)) {
    log('warn', 'monitor_overlap_skipped', { id: monitor.id });
    return;
  }
  running.add(monitor.id);
  try {
    const result = await CHECKERS[monitor.type](monitor);
    const now = Date.now();
    const decision = runtime.state.shouldEmit(
      monitor.id,
      result.status,
      monitor.heartbeatSeconds,
      now
    );
    if (!decision.emit) {
      log('info', 'monitor_suppressed', {
        id: monitor.id,
        type: monitor.type,
        status: result.status,
        reason: decision.reason,
      });
      return;
    }

    const event = buildEvent(monitor, result, runtime.delivery.source, now);
    const record = await runtime.spool.add(event, { monitorId: monitor.id });
    await runtime.state.record(monitor.id, result.status, now);
    log('info', 'monitor_result', {
      id: monitor.id,
      type: monitor.type,
      assetId: monitor.assetId,
      status: result.status,
      severity: result.severity,
      reason: decision.reason,
      eventId: event.eventId,
      spoolId: record.id,
    });
    await drainSpool();
  } catch (e) {
    log('error', 'monitor_error', {
      id: monitor.id,
      type: monitor.type,
      error: String((e && e.message) || e).slice(0, 300),
    });
  } finally {
    running.delete(monitor.id);
  }
}

function schedule(monitor) {
  const intervalMs = Math.max(15000, Number(monitor.intervalSeconds || 60) * 1000);
  let timer = null;
  const tick = async () => {
    await runMonitor(monitor);
    if (runtime.shuttingDown) return;
    timer = setTimeout(tick, intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
  };
  tick();
}

function assertIntakeUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('invalid_env:SG_INTAKE_URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('invalid_env:SG_INTAKE_URL');
  }
  return url.toString();
}

async function main() {
  const configPath = env('SG_CONFIG_PATH', '/app/config/monitors.json');
  const intakeUrl = assertIntakeUrl(requiredEnv('SG_INTAKE_URL'));
  const source = requiredEnv('SG_SOURCE_ID');
  const keyId = requiredEnv('SG_KEY_ID');
  const secret = requiredEnv('SG_SECRET_BASE64');

  const dataDir = env('SG_DATA_DIR', path.join(process.cwd(), 'data'));
  const spoolPath = env('SG_SPOOL_PATH', path.join(dataDir, 'spool.json'));
  const deadLetterPath = env('SG_DEAD_LETTER_PATH', path.join(dataDir, 'dead-letter.jsonl'));
  const statePath = env('SG_STATE_PATH', path.join(dataDir, 'state.json'));

  runtime.maxAttempts = envInt('SG_DELIVERY_MAX_ATTEMPTS', 8, { min: 1, max: 20 });
  runtime.backoffBaseMs = envInt('SG_BACKOFF_BASE_MS', 1000, { min: 100, max: 600000 });
  runtime.backoffMaxMs = envInt('SG_BACKOFF_MAX_MS', 300000, { min: 1000, max: 3600000 });
  const deliveryIntervalMs = envInt('SG_DELIVERY_INTERVAL_MS', 5000, { min: 1000, max: 600000 });
  const heartbeatSeconds = envInt('SG_HEARTBEAT_SECONDS', 6 * 60 * 60, {
    min: 0,
    max: 30 * 24 * 60 * 60,
  });
  const deliveryTimeoutMs = envInt('SG_DELIVERY_TIMEOUT_MS', 60000, { min: 1000, max: 180000 });
  const deliveryMaxBytes = envInt('SG_DELIVERY_MAX_RESPONSE_BYTES', 64 * 1024, {
    min: 1024,
    max: 1024 * 1024,
  });
  const spoolMaxRecords = envInt('SG_SPOOL_MAX_RECORDS', 1000, { min: 1, max: 100000 });
  const spoolMaxAgeSeconds = envInt('SG_SPOOL_MAX_AGE_SECONDS', 7 * 24 * 60 * 60, {
    min: 60,
    max: 365 * 24 * 60 * 60,
  });

  const config = loadConfig(configPath);
  const monitors = config.monitors;

  runtime.spool = await new Spool({
    path: spoolPath,
    deadLetterPath,
    maxRecords: spoolMaxRecords,
    maxAgeMs: spoolMaxAgeSeconds * 1000,
  }).init();
  runtime.state = await new MonitorState({ path: statePath, heartbeatSeconds }).init();
  runtime.delivery = {
    intakeUrl,
    source,
    keyId,
    secret,
    timeoutMs: deliveryTimeoutMs,
    maxResponseBytes: deliveryMaxBytes,
  };

  log('info', 'gateway_start', {
    monitors: monitors.length,
    configPath,
    source,
    spool: await runtime.spool.stats(),
  });

  // Recover anything left from a previous run before scheduling new ticks.
  await drainSpool().catch((e) => log('error', 'initial_drain_failed', { error: String(e) }));

  for (const monitor of monitors) schedule(monitor);

  const flush = setInterval(() => {
    drainSpool().catch((e) => log('error', 'drain_failed', { error: String(e) }));
  }, deliveryIntervalMs);
  if (typeof flush.unref === 'function') flush.unref();

  const shutdown = (signal) => {
    if (runtime.shuttingDown) return;
    runtime.shuttingDown = true;
    log('info', 'gateway_shutdown', { signal });
    setTimeout(() => process.exit(0), 50);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((e) => {
  log('error', 'fatal', { error: String(e && e.stack ? e.stack : e) });
  process.exit(1);
});
