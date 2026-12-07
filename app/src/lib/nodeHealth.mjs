// Pure node-health derivation for the incident graph. Node health is derived only
// from typed observations; incident lifecycle (open/recovered) is not used as proof
// of service health, and missing/old telemetry is unknown/stale rather than down.

export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function latestObservation(evidence) {
  return (evidence || [])
    .filter((item) => item && item.data)
    .sort((a, b) =>
      String(b.observedAt || b.fetchedAt || '').localeCompare(String(a.observedAt || a.fetchedAt || ''))
    )[0];
}

export function deriveServiceHealth(observation, now = Date.now()) {
  if (!observation) {
    return { health: 'unknown', observedStatus: null, observationSummary: null, freshness: null };
  }
  const freshness = observation.observedAt || observation.fetchedAt || null;
  const stale = freshness ? now - Date.parse(freshness) > STALE_AFTER_MS : false;
  const data = observation.data || {};
  let result = { health: 'unknown', observedStatus: null, observationSummary: null, freshness };

  if (typeof data.observedStatus === 'number') {
    const status = data.observedStatus;
    result = {
      health: status >= 500 ? 'down' : status >= 400 ? 'degraded' : 'healthy',
      observedStatus: status,
      observationSummary: `HTTP ${status}`,
      freshness,
    };
  } else if (typeof data.error === 'string') {
    result = {
      health: 'down',
      observedStatus: null,
      observationSummary: data.error.slice(0, 160),
      freshness,
    };
  } else if (['healthy', 'degraded', 'down', 'stale', 'unknown'].includes(data.health)) {
    result = {
      health: data.health,
      observedStatus: null,
      observationSummary: data.observationSummary || data.scenarioLabel || data.scenario || null,
      freshness,
    };
  } else if (Array.isArray(data.drifts)) {
    result = {
      health: data.drifts.length ? 'degraded' : 'healthy',
      observedStatus: null,
      observationSummary: `${data.drifts.length} drift(s)`,
      freshness,
    };
  } else if (Array.isArray(data.findings)) {
    result = {
      health: data.findings.length ? 'degraded' : 'healthy',
      observedStatus: null,
      observationSummary: `${data.findings.length} finding(s)`,
      freshness,
    };
  } else if (typeof data.status === 'string') {
    result = { health: 'unknown', observedStatus: null, observationSummary: data.status, freshness };
  }

  if (stale && result.health !== 'unknown') result.health = 'stale';
  return result;
}
