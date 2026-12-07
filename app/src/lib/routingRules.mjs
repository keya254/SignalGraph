import { z } from 'zod';
import { DEMO_PROJECT_KEY, DEMO_RUNBOOK_PAGE_ID, teamFor } from './demoConfig.mjs';

// Deterministic routing rules + idempotent task-plan helpers. Pure module (no
// @forge/* imports) so rule matching and task labels are unit-testable.

export const MAX_TASK_TEMPLATES = 10;

const TaskTemplateSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_.-]+$/, 'use letters, digits, dot, dash or underscore'),
    summary: z.string().trim().min(1).max(255),
    description: z.string().trim().max(2000).optional(),
    role: z.string().trim().max(120).optional(),
    requiresApproval: z.boolean().default(false),
    projectKey: z.string().trim().max(10).optional(),
    issueTypeId: z.string().trim().max(40).optional(),
    ownerAccountId: z.string().trim().max(200).optional(),
    ownerEmail: z.string().trim().max(200).optional(),
    assigneeGroup: z.string().trim().max(200).optional(),
    watcherGroups: z.array(z.string().trim().max(200)).max(20).optional(),
    watcherEmails: z.array(z.string().trim().max(200)).max(20).optional(),
    skills: z.array(z.string().trim().max(80)).max(20).optional(),
  })
  .strict();

const MatchSchema = z
  .object({
    service: z.string().trim().max(200).optional(),
    serviceIn: z.array(z.string().trim().max(200)).max(20).optional(),
    source: z.string().trim().max(100).optional(),
    environment: z.string().trim().max(50).optional(),
    severityIn: z.array(z.string().trim().max(50)).max(10).optional(),
  })
  .strict();

const RouteSchema = z
  .object({
    projectKey: z.string().trim().max(10).optional(),
    issueTypeId: z.string().trim().max(40).optional(),
    ownerAccountId: z.string().trim().max(200).optional(),
    ownerEmail: z.string().trim().max(200).optional(),
    assigneeGroup: z.string().trim().max(200).optional(),
    watcherGroups: z.array(z.string().trim().max(200)).max(20).optional(),
    watcherEmails: z.array(z.string().trim().max(200)).max(20).optional(),
    skills: z.array(z.string().trim().max(80)).max(20).optional(),
    teamRef: z.string().trim().max(200).optional(),
    runbookPageId: z.string().trim().max(40).optional(),
    slaMinutes: z.number().int().min(0).max(525600).optional(),
  })
  .strict();

export const RoutingRuleSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_.-]+$/, 'use letters, digits, dot, dash or underscore'),
    enabled: z.boolean().default(true),
    priority: z.number().int().min(0).max(10000).default(100),
    match: MatchSchema.default({}),
    route: RouteSchema.default({}),
    tasks: z.array(TaskTemplateSchema).max(MAX_TASK_TEMPLATES).default([]),
    demo: z.boolean().optional(),
  })
  .strict();

export const RoutingConfigSchema = z
  .object({
    version: z.number().int().min(1).default(1),
    rules: z.array(RoutingRuleSchema).max(100).default([]),
  })
  .strict();

export const EMPTY_ROUTING_CONFIG = { version: 1, rules: [] };

function globToRegExp(pattern) {
  const escaped = String(pattern)
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

export function matchesPattern(value, pattern) {
  if (!pattern || pattern === '*') return true;
  if (value === undefined || value === null) return false;
  return globToRegExp(pattern).test(String(value));
}

export function ruleMatches(rule, event, asset) {
  if (!rule || rule.enabled === false) return false;
  const match = rule.match || {};
  const service = (asset && asset.externalId) || (event && event.assetId);
  if (match.service && !matchesPattern(service, match.service)) return false;
  if (Array.isArray(match.serviceIn) && match.serviceIn.length) {
    const value = String(service || '');
    if (!match.serviceIn.some((pattern) => matchesPattern(value, pattern))) return false;
  }
  if (match.source && !matchesPattern(event && event.source, match.source)) return false;
  if (match.environment && !matchesPattern(event && event.environment, match.environment)) return false;
  if (Array.isArray(match.severityIn) && match.severityIn.length) {
    const severity = String((event && event.severity) || '').toLowerCase();
    if (!match.severityIn.map((s) => String(s).toLowerCase()).includes(severity)) return false;
  }
  return true;
}

export function sortRules(rules) {
  return (rules || [])
    .slice()
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100) || String(a.id).localeCompare(String(b.id)));
}

export function normalizeTaskTemplates(tasks) {
  const seen = new Set();
  const out = [];
  for (const task of tasks || []) {
    if (!task || !task.key) continue;
    const key = String(task.key).trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...task, key, requiresApproval: task.requiresApproval === true });
    if (out.length >= MAX_TASK_TEMPLATES) break;
  }
  return out;
}

// First enabled matching rule wins (priority asc, then id). Falls back to asset
// mappings for any field the rule does not set. Never guesses an owner.
export function resolveRouteFromRules(rules, event, asset) {
  const matched = sortRules(rules).find((rule) => ruleMatches(rule, event, asset)) || null;
  const route = (matched && matched.route) || {};
  const teamRef = route.teamRef || (asset && asset.teamRef) || null;
  const team = teamFor(teamRef);
  return {
    ruleId: matched ? matched.id : null,
    rationale: matched ? `matched rule ${matched.id}` : 'no configured rule; using asset mapping',
    projectKey: route.projectKey || (asset && asset.projectKey) || null,
    issueTypeId: route.issueTypeId || (asset && asset.issueTypeId) || null,
    ownerAccountId: route.ownerAccountId || (asset && asset.ownerAccountId) || null,
    ownerEmail: route.ownerEmail || null,
    assigneeGroup: route.assigneeGroup || (team && team.group) || null,
    watcherGroups: route.watcherGroups || [],
    watcherEmails: route.watcherEmails || [],
    skills: route.skills && route.skills.length ? route.skills : (team && team.skills) || [],
    teamRef,
    runbookPageId: route.runbookPageId || (asset && asset.runbookPageId) || null,
    slaMinutes: route.slaMinutes ?? null,
    tasks: normalizeTaskTemplates(matched && matched.tasks),
    matched: Boolean(matched),
  };
}

export function taskLabel(incidentKey, templateKey) {
  const raw = `sg-task-${incidentKey}-${templateKey}`.toLowerCase();
  return raw.replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 200);
}

export const WATER_DEMO_RULES = [
  {
    id: 'aquaflow-meter-path',
    enabled: true,
    priority: 10,
    demo: true,
    match: { serviceIn: ['aquaflow-meter-cohort-7'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Meter Operations', slaMinutes: 60 },
    tasks: [
      { key: 'restore-connectivity', summary: 'Restore smart-meter cohort connectivity', role: 'Meter Operations' },
      { key: 'inspect-field-hardware', summary: 'Inspect field hardware and gateways', role: 'Field Hardware' },
      { key: 'validate-iot-connectivity', summary: 'Validate IoT gateway connectivity', role: 'IoT Connectivity' },
      { key: 'validate-readings', summary: 'Validate readings and replay missing data', role: 'Platform Data' },
      { key: 'reconcile-billing', summary: 'Reconcile the affected AquaFlow billing run', role: 'Billing Operations' },
      { key: 'tenant-communication', summary: 'Prepare AquaFlow tenant communication', role: 'Customer Care', requiresApproval: true },
    ],
  },
  {
    id: 'aquaflow-hardware-path',
    enabled: true,
    priority: 10,
    demo: true,
    match: { serviceIn: ['aquaflow-field-hardware'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Field Hardware', slaMinutes: 60 },
    tasks: [
      { key: 'inspect-field-hardware', summary: 'Inspect and replace faulty field hardware', role: 'Field Hardware' },
      { key: 'validate-iot-connectivity', summary: 'Validate IoT gateway connectivity', role: 'IoT Connectivity' },
      { key: 'restore-connectivity', summary: 'Verify meter cohort recovery', role: 'Meter Operations' },
    ],
  },
  {
    id: 'aquaflow-iot-path',
    enabled: true,
    priority: 10,
    demo: true,
    match: { serviceIn: ['aquaflow-iot-gateway'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'IoT Connectivity', slaMinutes: 60 },
    tasks: [
      { key: 'validate-iot-connectivity', summary: 'Restore IoT gateway connectivity', role: 'IoT Connectivity' },
      { key: 'validate-ingestion', summary: 'Validate ingestion after gateway recovery', role: 'Platform Ingestion' },
      { key: 'restore-connectivity', summary: 'Verify meter fleet heartbeat', role: 'Meter Operations' },
    ],
  },
  {
    id: 'aquaflow-data-path',
    enabled: true,
    priority: 15,
    demo: true,
    match: {
      serviceIn: ['aquaflow-ingestion-api', 'aquaflow-readings-store', 'aquaflow-consumption-calc'],
      environment: 'production',
    },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Platform Ingestion', slaMinutes: 90 },
    tasks: [
      { key: 'validate-ingestion', summary: 'Validate AquaFlow ingestion pipeline', role: 'Platform Ingestion' },
      { key: 'validate-readings', summary: 'Validate readings and replay missing data', role: 'Platform Data' },
      { key: 'recalculate-consumption', summary: 'Recalculate consumption for affected meters', role: 'Billing Platform' },
      { key: 'reconcile-billing', summary: 'Check billing impact', role: 'Billing Operations' },
    ],
  },
  {
    id: 'aquaflow-billing-path',
    enabled: true,
    priority: 15,
    demo: true,
    match: {
      serviceIn: ['aquaflow-billing-run', 'aquaflow-invoice-delivery', 'aquaflow-tenant-ledger'],
      environment: 'production',
    },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Billing Operations', slaMinutes: 90 },
    tasks: [
      { key: 'reconcile-billing', summary: 'Reconcile rejected AquaFlow billing records', role: 'Billing Operations' },
      { key: 'validate-invoices', summary: 'Validate invoice delivery', role: 'Billing Communications' },
      { key: 'tenant-communication', summary: 'Prepare affected-tenant communication', role: 'Customer Care', requiresApproval: true },
    ],
  },
  {
    id: 'aquaflow-payment-path',
    enabled: true,
    priority: 10,
    demo: true,
    match: { serviceIn: ['aquaflow-payment-processor'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Payments Operations', slaMinutes: 60 },
    tasks: [
      { key: 'verify-settlement', summary: 'Verify AquaFlow payment settlement', role: 'Payments Operations' },
      { key: 'customer-payment-comms', summary: 'Prepare customer payment communication', role: 'Customer Care', requiresApproval: true },
    ],
  },
  {
    id: 'aquaflow-mobile-path',
    enabled: true,
    priority: 20,
    demo: true,
    match: { serviceIn: ['aquaflow-mobile-app'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Mobile App', slaMinutes: 120 },
    tasks: [
      { key: 'validate-mobile-app', summary: 'Validate the AquaFlow mobile app', role: 'Mobile App' },
      { key: 'prepare-customer-bulletin', summary: 'Prepare customer bulletin', role: 'Customer Care', requiresApproval: true },
    ],
  },
  {
    id: 'aquaflow-web-path',
    enabled: true,
    priority: 20,
    demo: true,
    match: { serviceIn: ['aquaflow-web-portal'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Web Portal', slaMinutes: 120 },
    tasks: [
      { key: 'validate-web-portal', summary: 'Validate the AquaFlow web portal', role: 'Web Portal' },
      { key: 'prepare-customer-bulletin', summary: 'Prepare customer bulletin', role: 'Customer Care', requiresApproval: true },
    ],
  },
  {
    id: 'aquaflow-care-path',
    enabled: true,
    priority: 20,
    demo: true,
    match: { serviceIn: ['aquaflow-customer-care'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Customer Care', slaMinutes: 120 },
    tasks: [
      { key: 'prepare-customer-bulletin', summary: 'Prepare AquaFlow customer bulletin', role: 'Customer Care', requiresApproval: true },
    ],
  },
];

// Add demo rules only when their IDs are absent, so an operator edit is preserved.
export function mergeDemoRules(existingRules) {
  const byId = new Map();
  for (const rule of existingRules || []) {
    if (rule && rule.id && !byId.has(rule.id)) byId.set(rule.id, rule);
  }
  for (const rule of WATER_DEMO_RULES) {
    if (!byId.has(rule.id)) byId.set(rule.id, rule);
  }
  return Array.from(byId.values());
}
