import * as repo from './repo';
import { deriveDemoScope } from './demoScope.mjs';
import { deriveServiceHealth, latestObservation } from './nodeHealth.mjs';
import { scopeFacts } from './briefing.mjs';

// Bounded evidence context for task/remediation descriptions: latest typed
// observation health + quantified demo-scope facts + today's ad schedule.
// Shared by taskDistribution (auto tasks) and approvals (approved tasks /
// generic remediations) so both describe work with the same recorded facts.
export async function loadEvidenceContext(incidentKey) {
  const evidence = await repo.listEvidence(incidentKey).catch(() => []);
  const derived = deriveServiceHealth(latestObservation(evidence || []), Date.now());
  const scope = deriveDemoScope(
    (evidence || [])
      .filter((item) => item && item.data)
      .map((item) => ({ data: item.data, observedAt: item.observedAt || item.fetchedAt || null }))
  );
  return {
    health: derived.health,
    observedStatus: derived.observedStatus ?? null,
    observationSummary: derived.observationSummary || null,
    facts: scope ? scopeFacts(scope) : [],
    adSchedule: (scope && scope.adSchedule) || [],
    playsConfirmedToday: scope ? scope.playsConfirmedToday : null,
    expectedPlaysToday: scope ? scope.expectedPlaysToday : null,
  };
}
