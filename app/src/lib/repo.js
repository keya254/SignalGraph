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

// Delivery health lives under a separate key so intake writes cannot race with
// (and clobber) a rotate/revoke of the source signing secret.
export async function getSourceHealth(sourceId) {
  return get(key.sourceHealth(sourceId), null);
}

export async function recordSourceDelivery(sourceId, patch) {
  const current =
    (await getSourceHealth(sourceId)) || { sourceId, delivery: { accepted: 0, rejected: 0 } };
  const delivery = { ...(current.delivery || {}), ...((patch && patch.delivery) || {}) };
  const updated = {
    ...current,
    sourceId,
    ...patch,
    delivery,
    lastReceivedAt: (patch && patch.lastReceivedAt) || new Date().toISOString(),
  };
  await put(key.sourceHealth(sourceId), updated);
  return updated;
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

// ---- Inbox (intake dedup + durable processing state) ----------------------
const INBOX_LEASE_MS = 5 * 60 * 1000;

export async function putInbox(record) {
  await addToIndex(key.idxInbox, `${record.sourceId}:${record.eventId}`);
  return put(key.inbox(record.sourceId, record.eventId), record);
}
export async function getInbox(sourceId, eventId) {
  return get(key.inbox(sourceId, eventId));
}
export async function updateInbox(sourceId, eventId, patch) {
  const current = await getInbox(sourceId, eventId);
  if (!current) return null;
  return putInbox({ ...current, ...patch });
}

// Composite id used by the inbox index.
function inboxId(record) {
  return `${record.sourceId}:${record.eventId}`;
}

export async function listInbox() {
  const ids = await get(key.idxInbox, []);
  const records = await Promise.all(
    ids.map(async (id) => {
      const sep = id.indexOf(':');
      if (sep < 0) return null;
      return getInbox(id.slice(0, sep), id.slice(sep + 1));
    })
  );
  return records.filter(Boolean);
}

// Best-effort single-flight claim. KVS has no atomic compare-and-set, so this
// narrows (not perfectly eliminates) concurrent processing. A stale lease is
// reclaimable so a crashed invocation cannot strand an event forever.
export async function claimInbox(sourceId, eventId, now = Date.now()) {
  const current = await getInbox(sourceId, eventId);
  if (!current || current.processed) return null;
  if (current.status === 'processing' && now - (current.claimedAt || 0) < INBOX_LEASE_MS) {
    return null;
  }
  const claimed = {
    ...current,
    status: 'processing',
    claimedAt: now,
    attempts: (current.attempts || 0) + 1,
  };
  await putInbox(claimed);
  return claimed;
}

export { INBOX_LEASE_MS };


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
export async function deleteAsset(externalId) {
  await removeFromIndex(key.idxAssets, externalId);
  await kvs.delete(key.asset(externalId));
}

// Latest healthy heartbeat per asset (recovery-first events that never became
// incidents). The fleet view reads this to show working assets green without
// inventing incidents for assets that simply report in healthy.
export async function putAssetHeartbeat(record) {
  return put(key.assetHeartbeat(record.assetId), record);
}
export async function getAssetHeartbeat(externalId) {
  return get(key.assetHeartbeat(externalId));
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
export async function deleteCorrelation(fingerprint) {
  await removeFromIndex(key.idxCorrelations, fingerprint);
  return kvs.delete(key.correlation(fingerprint));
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
export async function deleteIncident(incidentKey) {
  await removeFromIndex(key.idxIncidents, incidentKey);
  return kvs.delete(key.incident(incidentKey));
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
export async function deleteEvidence(incidentKey, evidenceId) {
  await removeFromIndex(key.idxEvidence(incidentKey), evidenceId);
  return kvs.delete(key.evidence(incidentKey, evidenceId));
}
export async function listEvidence(incidentKey) {
  const ids = await get(key.idxEvidence(incidentKey), []);
  return Promise.all(ids.map((id) => get(key.evidence(incidentKey, id))));
}

// ---- Proposals -------------------------------------------------------------
export async function putProposal(proposal) {
  if (proposal.issueKey) await addToIndex(key.idxProposals(proposal.issueKey), proposal.proposalId);
  return put(key.proposal(proposal.proposalId), proposal);
}
export async function listProposalsForIssue(issueKey) {
  const ids = await get(key.idxProposals(issueKey), []);
  const rows = await Promise.all(ids.map((id) => get(key.proposal(id))));
  return rows.filter(Boolean);
}
export async function getProposal(proposalId) {
  return get(key.proposal(proposalId));
}

// ---- Follow-up tasks -------------------------------------------------------
export async function putTask(task) {
  await addToIndex(key.idxTasks(task.incidentKey), task.templateKey);
  return put(key.task(task.incidentKey, task.templateKey), task);
}
export async function getTask(incidentKey, templateKey) {
  return get(key.task(incidentKey, templateKey));
}
export async function deleteTask(incidentKey, templateKey) {
  await removeFromIndex(key.idxTasks(incidentKey), templateKey);
  return kvs.delete(key.task(incidentKey, templateKey));
}
export async function listTasks(incidentKey) {
  const ids = await get(key.idxTasks(incidentKey), []);
  const rows = await Promise.all(ids.map((id) => getTask(incidentKey, id)));
  return rows.filter(Boolean);
}

// ---- Assignment round-robin ------------------------------------------------
export async function nextAssignmentCounter(groupName) {
  const k = key.assignmentCounter(groupName);
  const current = (await get(k, 0)) || 0;
  await put(k, current + 1);
  return current;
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
