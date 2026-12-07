// Pure helpers for the admin onboarding flow. Kept free of @forge/* imports so the
// validation/redaction logic is easy to reason about and reuse.

export const SOURCE_ID_RE = /^[a-z0-9][a-z0-9_.-]{1,63}$/;

export function normalizeSourceId(raw) {
  return String(raw == null ? '' : raw).trim().toLowerCase();
}

export function isValidSourceId(sourceId) {
  return SOURCE_ID_RE.test(normalizeSourceId(sourceId));
}

// Never return a stored signing secret unless it was just generated in this call.
export function publicSource(source) {
  if (!source) return null;
  const { secret, ...rest } = source;
  return { ...rest, hasSecret: Boolean(secret) };
}

export function publicAsset(asset) {
  if (!asset) return null;
  return { ...asset };
}

function clean(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

// Omitted field (undefined) keeps the existing value; a blank string clears it.
function choose(inputValue, baseValue) {
  if (inputValue === undefined) return baseValue == null ? null : baseValue;
  return clean(inputValue);
}

// Turn admin input (with blank optional fields) into a stored mapping record.
export function normalizeMapping(input, existing, actorId, now) {
  const base = existing || {};
  return {
    externalId: String(input.externalId || '').trim(),
    environment: choose(input.environment, base.environment) || 'production',
    sourceId: choose(input.sourceId, base.sourceId),
    projectKey: choose(input.projectKey, base.projectKey),
    issueTypeId: choose(input.issueTypeId, base.issueTypeId),
    ownerAccountId: choose(input.ownerAccountId, base.ownerAccountId),
    teamRef: choose(input.teamRef, base.teamRef),
    runbookPageId: choose(input.runbookPageId, base.runbookPageId),
    criticality: choose(input.criticality, base.criticality),
    impactedServices: base.impactedServices || [],
    demo: base.demo === true,
    createdAt: base.createdAt || now,
    verifiedAt: now,
    updatedBy: actorId || base.updatedBy || null,
  };
}

export function buildTestEvent({ sourceId, assetId, environment, signalType, status, severity, summary }, now = Date.now()) {
  const asset = clean(assetId) || 'test-service';
  return {
    eventId: `test-${now}-${Math.random().toString(36).slice(2, 8)}`,
    source: normalizeSourceId(sourceId),
    signalType: clean(signalType) || 'signalgraph_test',
    assetId: asset,
    environment: clean(environment) || 'production',
    status: clean(status) || 'open',
    severity: clean(severity) || 'info',
    summary: clean(summary) || 'SignalGraph signed test event',
    observedAt: new Date(now).toISOString(),
    deduplicationKey: `test-${normalizeSourceId(sourceId)}-${asset}`,
  };
}

// Documented wire contract shown in the admin UI. Secrets are never included.
export function eventContract() {
  return {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-SG-Source': '<sourceId>',
      'X-SG-Event': '<eventId>',
      'X-SG-Key-Id': '<keyId>',
      'X-SG-Timestamp': '<unix-seconds>',
      'X-SG-Signature': '<hmac-sha256-hex>',
    },
    canonicalPrefix: 'v1\nPOST\n<sourceId>\n<eventId>\n<keyId>\n<timestamp>\n',
    signature: 'HMAC-SHA256(base64DecodedSecret, canonicalPrefix + exactUtf8Body)',
    body: {
      eventId: '<unique per delivery>',
      source: '<sourceId>',
      signalType: '<e.g. http_health>',
      assetId: '<mapped service id>',
      environment: 'production',
      status: 'open | recovered',
      severity: 'info | low | medium | high | critical',
      summary: '<short human summary>',
      observedAt: '<ISO-8601>',
      deduplicationKey: '<stable per monitor+asset>',
      evidence: '<optional bounded object>',
    },
  };
}
