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

export const AssetSchema = z.object({
  externalId: z.string().min(1).max(200),
  environment: z.string().default('production'),
  ownerAccountId: z.string().nullable().optional(),
  teamRef: z.string().optional(),
  projectKey: z.string().optional(),
  runbookPageId: z.string().optional(),
  criticality: z.string().optional(),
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
});
