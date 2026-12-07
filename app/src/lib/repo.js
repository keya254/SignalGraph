import { kvs } from '@forge/kvs';
import { randomBytes } from 'node:crypto';
import { key } from './keys';

// Small wrappers so callers stay readable.
async function get(k, fallback = null) {
  const value = await kvs.get(k);
  return value === undefined ? fallback : value;
}

async function put(k, value) {
  await kvs.set(k, value);
  return value;
}

// Index arrays give us simple listing without Forge SQL. Concurrent writers can race,
// so higher-level code (intake, G3+) serialises writes per fingerprint where it matters.
async function addToIndex(indexKey, value) {
  const list = (await kvs.get(indexKey)) || [];
  if (!list.includes(value)) {
    list.push(value);
    await kvs.set(indexKey, list);
  }
}

async function removeFromIndex(indexKey, value) {
  const list = (await kvs.get(indexKey)) || [];
  await kvs.set(
    indexKey,
    list.filter((entry) => entry !== value)
  );
}

// ---- Sources ---------------------------------------------------------------
export async function putSource(source) {
  await addToIndex(key.idxSources, source.sourceId);
  return put(key.source(source.sourceId), source);
}
export async function getSource(sourceId) {
  return get(key.source(sourceId));
}
export async function listSources() {
  const ids = await get(key.idxSources, []);
  return Promise.all(ids.map(getSource));
}

// Ensures a source exists with a signing secret. Returns the full record (incl. secret).
// DEV/seed helper: used by diagnostics and the in-app simulator bootstrap. Rotate for prod.
export async function ensureSource(sourceId, { rotate = false } = {}) {
  const existing = await getSource(sourceId);
  if (existing && !rotate) return existing;
  const secret = randomBytes(32).toString('base64');
  const record = {
    sourceId,
    enabled: true,
    mappingVersion: 'v1',
    keyId: `k${Date.now().toString(36)}`,
    secret,
    createdAt: new Date().toISOString(),
  };
  await putSource(record);
  return record;
}

// ---- Inbox (intake dedup) --------------------------------------------------
export async function putInbox(record) {
  return put(key.inbox(record.sourceId, record.eventId), record);
}
export async function getInbox(sourceId, eventId) {
  return get(key.inbox(sourceId, eventId));
}

// ---- Assets ----------------------------------------------------------------
export async function putAsset(asset) {
  await addToIndex(key.idxAssets, asset.externalId);
  return put(key.asset(asset.externalId), asset);
}
export async function getAsset(externalId) {
  return get(key.asset(externalId));
}
export async function listAssets() {
  const ids = await get(key.idxAssets, []);
  return Promise.all(ids.map(getAsset));
}

// Ensures an asset mapping exists (idempotent). Merges defaults into an existing
// asset so newly added fields (e.g. impactedServices) can be seeded without wiping
// values already stored.
export async function ensureAsset(externalId, defaults = {}) {
  const existing = await getAsset(externalId);
  const merged = {
    externalId,
    environment: 'production',
    ownerAccountId: null,
    ...defaults,
    ...(existing || {}),
    verifiedAt: (existing && existing.verifiedAt) || new Date().toISOString(),
  };
  await putAsset(merged);
  return merged;
}

// ---- Correlations ----------------------------------------------------------
export async function putCorrelation(correlation) {
  await addToIndex(key.idxCorrelations, correlation.fingerprint);
  return put(key.correlation(correlation.fingerprint), correlation);
}
export async function getCorrelation(fingerprint) {
  return get(key.correlation(fingerprint));
}
export async function listCorrelations() {
  const fingerprints = await get(key.idxCorrelations, []);
  return Promise.all(fingerprints.map(getCorrelation));
}

// ---- Incidents -------------------------------------------------------------
export async function putIncident(incident) {
  await addToIndex(key.idxIncidents, incident.key);
  return put(key.incident(incident.key), incident);
}
export async function getIncident(incidentKey) {
  return get(key.incident(incidentKey));
}
export async function listIncidents() {
  const keys = await get(key.idxIncidents, []);
  const rows = await Promise.all(keys.map(getIncident));
  return rows.filter(Boolean);
}

// ---- Evidence --------------------------------------------------------------
export async function addEvidence(incidentKey, evidence) {
  await addToIndex(key.idxEvidence(incidentKey), evidence.id);
  return put(key.evidence(incidentKey, evidence.id), evidence);
}
export async function listEvidence(incidentKey) {
  const ids = await get(key.idxEvidence(incidentKey), []);
  return Promise.all(ids.map((id) => get(key.evidence(incidentKey, id))));
}

// ---- Proposals -------------------------------------------------------------
export async function putProposal(proposal) {
  return put(key.proposal(proposal.proposalId), proposal);
}
export async function getProposal(proposalId) {
  return get(key.proposal(proposalId));
}

// ---- Audit / outbox --------------------------------------------------------
export async function addAudit(entry) {
  await addToIndex(key.idxAudit, entry.operationId);
  return put(key.audit(entry.operationId), entry);
}
export async function listAudit() {
  const ids = await get(key.idxAudit, []);
  return Promise.all(ids.map((id) => get(key.audit(id))));
}

// ---- Dashboard aggregate ---------------------------------------------------
export async function getDashboard() {
  const [incidents, assets] = await Promise.all([listIncidents(), listAssets()]);
  const terminal = ['recovered', 'resolved', 'closed'];
  const active = incidents.filter((i) => !terminal.includes(i.state));
  const unowned = assets.filter((a) => !a.ownerAccountId);
  return {
    counts: { active: active.length, unowned: unowned.length, total: incidents.length },
    incidents: incidents
      .sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')))
      .slice(0, 50),
  };
}

// ---- Self test (used by the diagnostics web trigger) -----------------------
export async function repoSelfTest() {
  const fingerprint = 'selftest-fp';
  const now = new Date().toISOString();
  await putCorrelation({
    fingerprint,
    incidentKey: null,
    occurrenceCount: 1,
    state: 'open',
    firstSeen: now,
    lastSeen: now,
    version: 0,
  });
  const read = await getCorrelation(fingerprint);
  const correlations = await listCorrelations();
  const dashboard = await getDashboard();
  return {
    wrote: Boolean(read),
    read,
    listed: correlations.some((c) => c && c.fingerprint === fingerprint),
    dashboard: dashboard.counts,
  };
}
