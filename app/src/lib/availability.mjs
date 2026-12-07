// Pure availability response handling. The live hook calls an operator-configured
// provider; tests cover response parsing/filtering without network access.

export const AVAILABILITY_TIMEOUT_MS = 3000;

export function filterByAvailability(candidates, response) {
  const members = Array.isArray(candidates) ? candidates : [];
  const available =
    (response && (response.availableAccountIds || response.available)) || null;
  if (!Array.isArray(available) || available.length === 0) return null;
  const allowed = new Set(available.map(String));
  const filtered = members.filter((member) => allowed.has(String(member.accountId)));
  return filtered.length ? filtered : null;
}

export function availabilityRationale(provider, filtered) {
  if (!filtered) return 'availability provider returned no available members; using group round-robin';
  return `availability provider ${provider || 'configured'} selected an available member`;
}
