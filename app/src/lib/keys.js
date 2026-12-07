// Centralised KVS key builders so every module agrees on storage layout.
// Pattern: <entity>:<id>; index keys hold arrays of ids for simple listing.
export const key = {
  source: (sourceId) => `source:${sourceId}`,
  asset: (externalId) => `asset:${externalId}`,
  correlation: (fingerprint) => `correlation:${fingerprint}`,
  incident: (incidentKey) => `incident:${incidentKey}`,
  evidence: (incidentKey, evidenceId) => `evidence:${incidentKey}:${evidenceId}`,
  proposal: (proposalId) => `proposal:${proposalId}`,
  audit: (operationId) => `audit:${operationId}`,
  inbox: (sourceId, eventId) => `inbox:${sourceId}:${eventId}`,

  idxSources: 'idx:sources',
  idxAssets: 'idx:assets',
  idxCorrelations: 'idx:correlations',
  idxIncidents: 'idx:incidents',
  idxEvidence: (incidentKey) => `idx:evidence:${incidentKey}`,
  idxAudit: 'idx:audit',
};
