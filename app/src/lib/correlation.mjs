// Pure correlation/episode logic (unit-tested without Forge runtime).
//
// A correlation is one *episode* of failure for a fingerprint:
// - open events while investigating increment the occurrence count;
// - a recovery event closes the episode (state=recovered);
// - a stale open (observed at/before the recovery) never reopens it;
// - a genuinely newer open AFTER recovery starts a NEW episode: the old
//   Jira incident stays recovered as history and routing files a new one
//   (episode-scoped label), instead of reopening the old issue;
// - a recovery-first event (asset reporting healthy before any incident)
//   is a heartbeat, not an incident: heartbeatOnly correlations never
//   create Jira issues — they feed the asset heartbeat registry that the
//   fleet view uses to show working assets green.

export function applyEventToCorrelation(existing, event, fingerprint) {
  const eventTime = event.observedAt || new Date().toISOString();
  const isRecovery = event.status === 'recovered' || event.status === 'resolved';
  const sample = {
    assetId: event.assetId,
    environment: event.environment,
    signalType: event.signalType,
    severity: event.severity,
  };

  if (!existing) {
    return {
      fingerprint,
      incidentKey: null,
      heartbeatOnly: isRecovery,
      episode: 0,
      occurrenceCount: 1,
      firstSeen: eventTime,
      lastSeen: eventTime,
      state: isRecovery ? 'recovered' : 'open',
      version: 0,
      sample,
    };
  }

  const lastSeen = existing.lastSeen || existing.firstSeen || '';

  // New episode: failure returned after this episode recovered.
  if (!isRecovery && existing.state === 'recovered' && eventTime > lastSeen) {
    return {
      fingerprint,
      incidentKey: null,
      heartbeatOnly: false,
      episode: (existing.episode || 0) + 1,
      previousIncidentKey: existing.incidentKey || null,
      recoveredAt: lastSeen || null,
      occurrenceCount: 1,
      firstSeen: eventTime,
      lastSeen: eventTime,
      state: 'open',
      version: (existing.version || 0) + 1,
      sample: existing.sample || sample,
    };
  }

  let nextState = existing.state;
  if (isRecovery) {
    nextState = 'recovered';
  } else if (existing.state === 'recovered') {
    // Stale/late open at or before the last seen time: stays recovered.
    nextState = 'recovered';
  }

  return {
    ...existing,
    occurrenceCount: (existing.occurrenceCount || 0) + 1,
    lastSeen: eventTime > lastSeen ? eventTime : lastSeen,
    version: (existing.version || 0) + 1,
    state: nextState,
  };
}
