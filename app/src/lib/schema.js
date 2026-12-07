import { z } from 'zod';

// Inbound signal event. Field names follow the handbook contract.
// We keep several fields permissive (optional / any string) so varied vendors are
// not rejected outright; strict normalisation/threat checks happen in intake (G3+).
export const EventSchema = z.object({
  eventId: z.string().min(1).max(200),
  source: z.string().min(1).max(100),
  signalType: z.string().min(1).max(100),
  assetId: z.string().min(1).max(200),
  environment: z.string().max(50).default('production'),
  status: z.string().max(50).default('open'),
  severity: z.string().max(50).optional(),
  summary: z.string().max(2000).optional(),
  observedAt: z.string().optional(),
  deduplicationKey: z.string().max(200).optional(),
  evidence: z.record(z.string(), z.unknown()).optional(),
});

export const SourceSchema = z.object({
  sourceId: z.string().min(1).max(100),
  enabled: z.boolean().default(true),
  mappingVersion: z.string().default('v1'),
});

// Admin-supplied input for creating a source. The signing secret is generated
// server-side and revealed once; it is never accepted from the browser.
export const SourceConfigSchema = z.object({
  sourceId: z.string().trim().min(2).max(64),
  name: z.string().trim().max(120).optional().default(''),
  environment: z.string().trim().max(50).optional().default('production'),
  provider: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['generic', 'alertmanager', 'grafana']))
    .optional()
    .default('generic'),
  signatureHeader: z.string().trim().max(100).optional(),
  timestampHeader: z.string().trim().max(100).optional(),
});

// Admin-supplied service/asset mapping. Empty strings are treated as "unset".
export const AssetMappingSchema = z.object({
  externalId: z.string().trim().min(1).max(200),
  environment: z.string().trim().max(50).optional().default('production'),
  sourceId: z.string().trim().max(100).optional(),
  projectKey: z.string().trim().max(10).optional(),
  issueTypeId: z.string().trim().max(40).optional(),
  ownerAccountId: z.string().trim().max(200).optional(),
  teamRef: z.string().trim().max(200).optional(),
  runbookPageId: z.string().trim().max(40).optional(),
  criticality: z.string().trim().max(20).optional(),
});

export const AssetSchema = z.object({
  externalId: z.string().min(1).max(200),
  environment: z.string().default('production'),
  ownerAccountId: z.string().nullable().optional(),
  teamRef: z.string().optional(),
  projectKey: z.string().optional(),
  issueTypeId: z.string().optional(),
  sourceId: z.string().nullable().optional(),
  runbookPageId: z.string().optional(),
  criticality: z.string().optional(),
  demo: z.boolean().optional(),
  verifiedAt: z.string().optional(),
});

export const CorrelationSchema = z.object({
  fingerprint: z.string().min(1),
  incidentKey: z.string().nullable().optional(),
  occurrenceCount: z.number().int().nonnegative().default(0),
  firstSeen: z.string().optional(),
  lastSeen: z.string().optional(),
  state: z.string().default('open'),
  version: z.number().int().nonnegative().default(0),
});

export const IncidentSchema = z.object({
  key: z.string().min(1),
  fingerprint: z.string().optional(),
  assetId: z.string().optional(),
  state: z.string().default('investigating'),
  severity: z.string().optional(),
  summary: z.string().optional(),
  ownerAccountId: z.string().nullable().optional(),
  firstSeen: z.string().optional(),
  lastSeen: z.string().optional(),
  demo: z.boolean().optional(),
});
