import { kvs } from '@forge/kvs';
import * as repo from './repo';
import { key } from './keys';
import {
  EMPTY_ROUTING_CONFIG,
  RoutingConfigSchema,
  SMARTAD_DEMO_RULES,
  mergeDemoRules,
} from './routingRules.mjs';
import { DEMO_PROJECT_KEY, DEMO_RUNBOOK_PAGE_ID } from './demoConfig.mjs';

function normalize(raw) {
  if (!raw) return { ...EMPTY_ROUTING_CONFIG, rules: [] };
  const result = RoutingConfigSchema.safeParse(raw);
  if (!result.success) {
    console.error('[routingRules] stored_config_invalid', result.error.message);
    return { ...EMPTY_ROUTING_CONFIG, rules: [] };
  }
  return result.data;
}

export async function getRoutingConfig() {
  return normalize(await kvs.get(key.routingRules));
}

export async function saveRoutingConfigText(text, actorAccountId) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || '{}'));
  } catch (e) {
    throw new Error(`routing_rules_invalid_json:${e.message}`);
  }
  const result = RoutingConfigSchema.safeParse(parsed);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`routing_rules_invalid:${detail}`);
  }
  await kvs.set(key.routingRules, result.data);
  await repo.addAudit({
    operationId: `routing-rules-save-${Date.now()}`,
    action: 'routing.rules.save',
    actorAccountId: actorAccountId || null,
    at: new Date().toISOString(),
    ruleCount: result.data.rules.length,
  });
  return result.data;
}

export async function ensureSmartAdRoutingRules(actorAccountId) {
  const current = await getRoutingConfig();
  const demoById = Object.fromEntries(SMARTAD_DEMO_RULES.map((rule) => [rule.id, rule]));
  const withoutLegacy = current.rules.filter((rule) => !(rule && typeof rule.id === 'string' && rule.id.startsWith('aquaflow-')));
  const merged = mergeDemoRules(withoutLegacy).map((rule) => {
    const demo = demoById[rule.id];
    if (!demo) return rule;
    const mergeTemplates = (demoTemplates, existingTemplates) =>
      (demoTemplates || []).map((template) => {
        const existing = (existingTemplates || []).find((task) => task.key === template.key);
        return existing ? { ...template, ...existing } : template;
      });
    const tasks = mergeTemplates(demo.tasks, rule.tasks);
    const tasksOnRecovery = mergeTemplates(demo.tasksOnRecovery, rule.tasksOnRecovery);
    const route = { ...demo.route, ...(rule.route || {}), projectKey: DEMO_PROJECT_KEY };
    if (route.runbookPageId === DEMO_RUNBOOK_PAGE_ID) delete route.runbookPageId;
    return { ...rule, route, tasks, tasksOnRecovery };
  });
  if (merged.length === withoutLegacy.length && JSON.stringify(merged) === JSON.stringify(withoutLegacy)) {
    return current;
  }
  const next = { version: 1, rules: merged };
  await kvs.set(key.routingRules, next);
  await repo.addAudit({
    operationId: `routing-rules-demo-${Date.now()}`,
    action: 'routing.rules.demo_seed',
    actorAccountId: actorAccountId || null,
    at: new Date().toISOString(),
    ruleCount: next.rules.length,
  });
  return next;
}
