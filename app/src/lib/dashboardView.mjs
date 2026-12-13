// Pure derivations for the operations overview: priority ordering, fleet
// status, quantified business impact, report metrics, and the heartbeat
// watchdog policy maths. Everything here is computed only from recorded
// incidents/assets/tasks — absence of a signal is reported as "unknown",
// never as healthy, and unmeasured metrics (availability, detection time)
// stay null rather than being estimated.

export const FLEET_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

const TERMINAL = new Set(['recovered', 'resolved', 'closed']);
const text = (v) => (typeof v === 'string' ? v : '');

export const isTerminalState = (state) => TERMINAL.has(String(state || '').toLowerCase());
export const isActiveIncident = (incident) => Boolean(incident) && !isTerminalState(incident.state);

export function severityRank(severity) {
  switch (String(severity || '').toLowerCase()) {
    case 'critical': return 0;
    case 'high': return 1;
    case 'medium': return 2;
    case 'low': return 3;
    default: return 4;
  }
}

export function priorityLabel(severity) {
  const s = String(severity || '').toLowerCase();
  if (s === 'critical') return 'Critical';
  if (s === 'high') return 'High';
  if (s === 'medium') return 'Medium';
  if (s === 'low') return 'Low';
  return null;
}

export const isHighPriority = (severity) => severityRank(severity) <= 1;

// Highest priority first; ties break on the most recent signal.
export function sortByPriority(incidents = []) {
  return (incidents || []).slice().sort((a, b) => {
    const bySeverity = severityRank(a && a.severity) - severityRank(b && b.severity);
    if (bySeverity !== 0) return bySeverity;
    return String((b && b.lastSeen) || '').localeCompare(String((a && a.lastSeen) || ''));
  });
}

// Coarse, deterministic category from signal/asset vocabulary. Unknown kinds
// fall to "Other" — the category describes the failing thing, not its cause.
export function incidentCategory(item = {}) {
  const hay = `${text(item.signalType)} ${text(item.assetId)} ${text(item.summary)}`.toLowerCase();
  if (/heartbeat|screen|display|player|device|hardware|meter|sensor/.test(hay)) return 'Hardware';
  if (/database|postgres|mysql|\bdb\b|sql/.test(hay)) return 'Database';
  if (/network|gateway|connectivity|dns|traffic/.test(hay)) return 'Network';
  if (/api|http|application|submission|checkout|payment|webhook/.test(hay)) return 'API';
  return 'Other';
}

export const REPORT_CATEGORIES = ['Network', 'Hardware', 'API', 'Database', 'Other'];

// Asset inventory "type" label for the monitored-assets list.
export function assetType(asset = {}) {
  const hay = `${text(asset.externalId)} ${text(asset.externalId)}`.toLowerCase();
  if (/screen|display|player|meter|sensor|device|hardware/.test(hay)) return 'Hardware';
  if (/gateway/.test(hay)) return 'Network';
  if (/api|app|application|checkout|payment|submission/.test(hay)) return 'API';
  if (/database|db-|postgres|mysql/.test(hay)) return 'Database';
  return 'Service';
}

const isHeartbeatLike = (incident) =>
  /heartbeat|screen|display|offline|player/.test(
    `${text(incident && incident.signalType)} ${text(incident && incident.summary)}`.toLowerCase()
  );

// One asset's fleet status from its OWN latest incident only (plus its
// heartbeat registry entry):
//  - active heartbeat/screen incident -> down ("Offline")
//  - any other active incident        -> degraded
//  - fresh (<24h) healthy heartbeat or recovery signal -> working
//  - stale signal or no signal        -> unknown (never assumed healthy)
export function deriveAssetStatus(asset, incidents = [], now = Date.now(), heartbeat = null) {
  const externalId = asset && asset.externalId;
  const own = (incidents || [])
    .filter((i) => i && i.assetId === externalId)
    .sort((a, b) => String(b.lastSeen || b.firstSeen || '').localeCompare(String(a.lastSeen || a.firstSeen || '')));
  const active = own.find(isActiveIncident) || null;
  if (active) {
    const down = isHeartbeatLike(active);
    return {
      status: down ? 'down' : 'degraded',
      label: down ? 'Offline' : 'Degraded',
      incidentKey: active.key || null,
      severity: active.severity || null,
      signalType: active.signalType || null,
      since: active.firstSeen || null,
      basis: `${down ? 'Offline' : 'Degraded'} — latest signal is the active incident ${active.key || ''}`.trim(),
    };
  }
  const latest = own[0] || null;
  const heartbeatAt = (heartbeat && heartbeat.at) || null;
  const heartbeatMs = heartbeatAt ? Date.parse(heartbeatAt) : NaN;
  if (Number.isFinite(heartbeatMs) && now - heartbeatMs <= FLEET_STALE_AFTER_MS) {
    return {
      status: 'working', label: 'Working', incidentKey: latest && latest.key ? latest.key : null,
      severity: latest ? latest.severity || null : null, signalType: (heartbeat && heartbeat.signalType) || (latest && latest.signalType) || null, since: heartbeatAt,
      heartbeatAt,
      basis: `Fresh healthy heartbeat at ${heartbeatAt}${heartbeat && heartbeat.source ? ` via ${heartbeat.source}` : ''}`,
    };
  }
  if (latest) {
    const at = latest.lastSeen || latest.firstSeen || null;
    const ms = at ? Date.parse(at) : NaN;
    if (Number.isFinite(ms) && now - ms > FLEET_STALE_AFTER_MS) {
      return {
        status: 'unknown', label: 'No signal — unknown', incidentKey: latest.key || null,
        severity: latest.severity || null, signalType: latest.signalType || null, since: at,
        basis: `Last signal ${at} is older than 24h — too stale to call this asset healthy or down`,
      };
    }
    if (isTerminalState(latest.state)) {
      return {
        status: 'working', label: 'Working', incidentKey: latest.key || null,
        severity: latest.severity || null, signalType: latest.signalType || null, since: at,
        basis: `Fresh recovery signal on its own incident ${latest.key || ''}`.trim(),
      };
    }
  }
  return {
    status: 'unknown', label: 'No signal yet', incidentKey: null, severity: null, signalType: null, since: null,
    basis: 'No incident signal recorded for this asset — unknown, not assumed healthy',
  };
}

// Client-safe asset view: mapping/catalogue fields only. Raw owner account
// IDs are deliberately excluded (people are shown by display name or not at all).
export function publicAssetView(asset, statusInfo = {}) {
  if (!asset) return null;
  const impacted = Array.isArray(asset.impactedServices)
    ? asset.impactedServices.map((s) => (typeof s === 'string' ? s : s && s.externalId)).filter(Boolean)
    : [];
  return {
    externalId: asset.externalId || null,
    type: assetType(asset),
    environment: asset.environment || null,
    teamRef: asset.teamRef || null,
    projectKey: asset.projectKey || null,
    criticality: asset.criticality || null,
    sourceId: asset.sourceId || null,
    runbookPageId: asset.runbookPageId || null,
    location: asset.location || null,
    company: asset.company || null,
    demo: Boolean(asset.demo),
    impactedServices: impacted,
    verifiedAt: asset.verifiedAt || null,
    status: statusInfo.status || 'unknown',
    statusLabel: statusInfo.label || 'No signal yet',
    incidentKey: statusInfo.incidentKey || null,
    severity: statusInfo.severity || null,
    signalType: statusInfo.signalType || null,
    since: statusInfo.since || null,
    lastHeartbeatAt: statusInfo.heartbeatAt || null,
    basis: statusInfo.basis || null,
  };
}

export function deriveFleetHealth(assets = [], incidents = [], now = Date.now(), heartbeatsByAsset = {}) {
  const views = (assets || [])
    .filter(Boolean)
    .map((asset) => publicAssetView(asset, deriveAssetStatus(asset, incidents, now, heartbeatsByAsset[asset.externalId] || null)))
    .sort((a, b) => String(a.externalId).localeCompare(String(b.externalId)));
  const counts = { total: views.length, down: 0, degraded: 0, working: 0, unknown: 0 };
  for (const v of views) counts[v.status] = (counts[v.status] || 0) + 1;
  counts.withActiveIncident = counts.down + counts.degraded;
  return { assets: views, counts };
}

// Quantified business impact from per-incident ad schedules (demo evidence).
// `enriched` items carry affected.adSchedule (campaign/client/plays/value).
// Returns hasData=false when no schedule was recorded anywhere, so the UI
// can show "not recorded" instead of a misleading zero.
export function deriveBusinessImpact(enriched = []) {
  const ads = [];
  for (const inc of enriched || []) {
    const schedule = (inc && inc.affected && inc.affected.adSchedule) || (inc && inc.adSchedule) || [];
    for (const ad of schedule) ads.push(ad);
  }
  if (!ads.length) {
    return { hasData: false, campaignsAffected: null, clientsAffected: null, scheduledPlays: null, valueKES: null };
  }
  const campaignKeys = new Set(ads.map((a) => `${a.client || ''}|${a.campaign || ''}`));
  const clients = new Set(ads.map((a) => a.client).filter(Boolean));
  return {
    hasData: true,
    campaignsAffected: campaignKeys.size,
    clientsAffected: clients.size,
    scheduledPlays: ads.reduce((s, a) => s + (Number.isFinite(a.playsBookedToday) ? a.playsBookedToday : 0), 0),
    valueKES: ads.reduce((s, a) => s + (Number.isFinite(a.valueKES) ? a.valueKES : 0), 0),
  };
}

// Report metrics from recorded incidents only. Availability and mean time to
// detect are NOT derivable from incident records (SignalGraph confirms
// incidents from signals; it does not measure continuous uptime), so they
// stay null with a reason instead of being invented.
export function deriveReportMetrics(incidents = [], now = Date.now()) {
  const list = (incidents || []).filter(Boolean);
  const recovered = list.filter((i) => isTerminalState(i.state));
  const durationsMin = recovered
    .map((i) => {
      const first = Date.parse(i.firstSeen || '');
      const last = Date.parse(i.lastSeen || '');
      return Number.isFinite(first) && Number.isFinite(last) && last >= first ? (last - first) / 60000 : null;
    })
    .filter((d) => d != null);
  const byCategory = REPORT_CATEGORIES.map((category) => ({
    category,
    count: list.filter((i) => incidentCategory(i) === category).length,
  }));
  return {
    resolvedCount: recovered.length,
    activeCount: list.filter(isActiveIncident).length,
    meanTimeToResolveMinutes: durationsMin.length
      ? Math.round((durationsMin.reduce((s, d) => s + d, 0) / durationsMin.length) * 10) / 10
      : null,
    meanTimeToResolveSample: durationsMin.length,
    availabilityPercent: null,
    availabilityNote: 'Not measured — SignalGraph records incident signals, not continuous uptime. Connect your monitoring for availability.',
    meanTimeToDetectMinutes: null,
    duplicateObservationsSuppressed: list.reduce((s, i) => s + Math.max(0, (Number(i.occurrenceCount) || 1) - 1), 0),
    reopenings: list.reduce((s, i) => s + (Number(i.verificationReopens) || 0), 0),
    slaOverdue: list.filter((i) => isActiveIncident(i) && i.slaDueAt && Date.parse(i.slaDueAt) < now).length,
    byCategory,
  };
}

// Heartbeat watchdog policy maths (illustrative policy, §8 of the redesign):
// a missed-heartbeat threshold converts an expected interval into a nominal
// detection window; required healthy signals convert into a recovery window.
// These describe a policy a monitor/gateway can enforce — SignalGraph itself
// confirms incidents from signed open/recovered events.
export function monitoringPolicy({ intervalSeconds, missedHeartbeats, healthySignalsRequired } = {}) {
  const positive = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback);
  const interval = positive(intervalSeconds, 60);
  const missed = positive(missedHeartbeats, 3);
  const healthy = positive(healthySignalsRequired, 2);
  return {
    intervalSeconds: interval,
    missedHeartbeats: missed,
    healthySignalsRequired: healthy,
    detectionSeconds: interval * missed,
    recoverySeconds: interval * healthy,
  };
}

export function formatDurationSeconds(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (s < 60) return `${s} sec`;
  if (s % 60 === 0) return `${s / 60} min`;
  return `${(s / 60).toFixed(1).replace(/\.0$/, '')} min`;
}
