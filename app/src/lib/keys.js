// Centralised KVS key builders so every module agrees on storage layout.
// Pattern: <entity>:<id>; index keys hold arrays of ids for simple listing.
export const key = {
  source: (sourceId) => `source:${sourceId}`,
  sourceHealth: (sourceId) => `sourcehealth:${sourceId}`,
  asset: (externalId) => `asset:${externalId}`,
  assetHeartbeat: (externalId) => `asset-heartbeat:${externalId}`,
  correlation: (fingerprint) => `correlation:${fingerprint}`,
  incident: (incidentKey) => `incident:${incidentKey}`,
  evidence: (incidentKey, evidenceId) => `evidence:${incidentKey}:${evidenceId}`,
  proposal: (proposalId) => `proposal:${proposalId}`,
  task: (incidentKey, templateKey) => `task:${incidentKey}:${templateKey}`,
  audit: (operationId) => `audit:${operationId}`,
  inbox: (sourceId, eventId) => `inbox:${sourceId}:${eventId}`,

  idxSources: 'idx:sources',
  idxInbox: 'idx:inbox',
  idxAssets: 'idx:assets',
  idxCorrelations: 'idx:correlations',
  idxIncidents: 'idx:incidents',
  idxEvidence: (incidentKey) => `idx:evidence:${incidentKey}`,
  idxProposals: (incidentKey) => `idx:proposals:${incidentKey}`,
  idxTasks: (incidentKey) => `idx:tasks:${incidentKey}`,
  idxAudit: 'idx:audit',

  routingRules: 'config:routingRules',
  assignmentCounter: (groupName) => `assign:counter:${groupName}`,
};
