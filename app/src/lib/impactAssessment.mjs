// Evidence-based impact assessment for downstream (configured) services.
//
// A downstream service is only called "affected" when it has its own fresh
// signal (an open incident of its own), only called "working" when it has a
// fresh recovery/healthy signal, and otherwise "unknown" — a configured
// dependency with no signal is not affected, and absence of telemetry is not
// proof of health either. Stale signals (>24h, matching nodeHealth) degrade
// to unknown rather than being presented as current fact.

export const IMPACT_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

const TERMINAL_RECOVERED = new Set(['recovered', 'resolved', 'closed']);

function latestIncidentForAsset(incidents, assetId, excludeKey) {
  return (incidents || [])
    .filter((i) => i && i.assetId === assetId && i.key !== excludeKey)
    .sort((a, b) => String(b.lastSeen || b.firstSeen || '').localeCompare(String(a.lastSeen || a.firstSeen || '')))[0];
}

export function assessServices({ incident, impactedAssets = [], incidents = [], now = Date.now() } = {}) {
  const currentKey = incident && incident.key;
  return (impactedAssets || []).map((asset) => {
    const externalId = asset && asset.externalId;
    const base = {
      externalId: externalId || null,
      teamRef: (asset && asset.teamRef) || null,
      runbookPageId: (asset && asset.runbookPageId) || null,
      criticality: (asset && asset.criticality) || null,
      demo: Boolean(asset && asset.demo),
    };
    if (!externalId) return { ...base, status: 'unknown', health: 'unknown', basis: 'configured dependency without an asset reference', signal: null };

    const own = latestIncidentForAsset(incidents, externalId, currentKey);
    if (!own) {
      return {
        ...base,
        status: 'unknown',
        health: 'unknown',
        basis: 'No signal received for this service — configured dependency only, not observed affected',
        signal: null,
      };
    }

    const signalAt = own.lastSeen || own.firstSeen || null;
    const signalMs = signalAt ? Date.parse(signalAt) : NaN;
    const signal = {
      incidentKey: own.key || null,
      state: own.state || null,
      summary: own.summary || own.signalType || null,
      severity: own.severity || null,
      at: signalAt,
    };
    if (Number.isFinite(signalMs) && now - signalMs > IMPACT_STALE_AFTER_MS) {
      return {
        ...base,
        status: 'unknown',
        health: 'unknown',
        basis: `Last signal ${signalAt} is stale (>24h) — not enough to call this service affected or working`,
        signal,
      };
    }
    if (TERMINAL_RECOVERED.has(String(own.state || '').toLowerCase())) {
      return {
        ...base,
        status: 'working',
        health: 'healthy',
        basis: `Recovery signal on its own incident ${own.key}`,
        signal,
      };
    }
    return {
      ...base,
      status: 'affected',
      health: null, // filled by caller from the service's own evidence when available
      basis: `Its own open incident ${own.key} is signalling`,
      signal,
    };
  });
}

export function summarizeImpact(assessments = []) {
  const by = (status) => assessments.filter((a) => a.status === status);
  return {
    affected: by('affected'),
    working: by('working'),
    unknown: by('unknown'),
    counts: {
      affected: by('affected').length,
      working: by('working').length,
      unknown: by('unknown').length,
      total: assessments.length,
    },
  };
}
