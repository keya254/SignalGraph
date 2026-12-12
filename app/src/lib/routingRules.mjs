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
    signalTypes: z.array(z.string().trim().max(100)).max(20).optional(),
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
    tasksOnRecovery: z.array(TaskTemplateSchema).max(MAX_TASK_TEMPLATES).default([]),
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
  if (Array.isArray(match.signalTypes) && match.signalTypes.length) {
    if (!match.signalTypes.some((pattern) => matchesPattern(event && event.signalType, pattern))) return false;
  }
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
    tasksOnRecovery: normalizeTaskTemplates(matched && matched.tasksOnRecovery),
    matched: Boolean(matched),
  };
}

export function taskLabel(incidentKey, templateKey) {
  const raw = `sg-task-${incidentKey}-${templateKey}`.toLowerCase();
  return raw.replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 200);
}

export const SMARTAD_DEMO_RULES = [
  {
    id: 'smartad-screen-down',
    enabled: true,
    priority: 10,
    demo: true,
    match: { service: 'smartad-screen-*', environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Field Operations', slaMinutes: 60 },
    tasks: [
      { key: 'restore-screen', summary: 'Restore screen display and player heartbeat', role: 'Field Operations', description: 'Attend the screen, restore power/display and player heartbeat. Confirm with monitoring that proof-of-play counting resumes.' },
      { key: 'verify-proof-of-play', summary: 'Verify proof-of-play counting has resumed', role: 'Monitoring & Proof-of-Play' },
      { key: 'prepare-advertiser-notice', summary: 'Prepare apology and make-good notice for affected advertisers', role: 'Marketing Communications', requiresApproval: true, description: 'Draft using the ads scheduled on this screen today (see incident evidence). Do not send until approved by a human.' },
    ],
    tasksOnRecovery: [
      { key: 'advertiser-all-clear', summary: 'Confirm to affected advertisers that the screen is restored', role: 'Marketing Communications', requiresApproval: true, description: 'Send only after Field Operations confirms the screen is live and proof-of-play has resumed. Reference make-good plays for the downtime window.' },
      { key: 'reconcile-make-good-plays', summary: 'Reconcile make-good plays for missed ads', role: 'Monitoring & Proof-of-Play', description: 'Compare booked vs confirmed plays for the outage window and credit/schedule make-good plays per client agreements.' },
    ],
  },
  {
    id: 'smartad-campaign-app-errors',
    enabled: true,
    priority: 10,
    demo: true,
    match: { serviceIn: ['smartad-campaign-app'], signalTypes: ['application_errors', 'application_outage'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Platform Engineering', slaMinutes: 60 },
    tasks: [
      { key: 'restore-submissions', summary: 'Restore campaign submission and payment API', role: 'Platform Engineering' },
      { key: 'verify-submission-flow', summary: 'Verify advertisers can submit and pay end-to-end', role: 'Platform Engineering' },
      { key: 'prepare-customer-notice', summary: 'Prepare notice for advertisers blocked from submitting', role: 'Marketing Communications', requiresApproval: true },
    ],
    tasksOnRecovery: [
      { key: 'confirm-submissions-recovered', summary: 'Confirm submissions recovered and notify affected advertisers', role: 'Marketing Communications', requiresApproval: true },
    ],
  },
  {
    id: 'smartad-review-backlog',
    enabled: true,
    priority: 11,
    demo: true,
    match: { serviceIn: ['smartad-campaign-app'], signalTypes: ['review_backlog'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Campaign Review', slaMinutes: 120 },
    tasks: [
      { key: 'assign-reviewers', summary: 'Assign waiting campaign applications to reviewers', role: 'Campaign Review', description: 'Approve applications that meet criteria; deny others with the specific reason so the customer can fix and resubmit.' },
      { key: 'notify-applicants-sla', summary: 'Notify applicants whose review breached the SLA', role: 'Marketing Communications', requiresApproval: true },
    ],
  },
  {
    id: 'smartad-scheduler-errors',
    enabled: true,
    priority: 10,
    demo: true,
    match: { serviceIn: ['smartad-playout-scheduler'], environment: 'production' },
    route: { projectKey: DEMO_PROJECT_KEY, teamRef: 'Playout Scheduling', slaMinutes: 60 },
    tasks: [
      { key: 'restore-scheduling', summary: 'Restore playout scheduling and screen content push', role: 'Playout Scheduling' },
      { key: 'verify-screen-content', summary: 'Verify every screen received the current playlist', role: 'Monitoring & Proof-of-Play' },
    ],
  },
];

// Add demo rules only when their IDs are absent, so an operator edit is preserved.
export function mergeDemoRules(existingRules) {
  const byId = new Map();
  for (const rule of existingRules || []) {
    if (rule && rule.id && !byId.has(rule.id)) byId.set(rule.id, rule);
  }
  for (const rule of SMARTAD_DEMO_RULES) {
    if (!byId.has(rule.id)) byId.set(rule.id, rule);
  }
  return Array.from(byId.values());
}
