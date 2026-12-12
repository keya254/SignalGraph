const toNumber = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

// Summarize the synthetic demo scope from monitor evidence. Only observations
// explicitly marked demo:true are used, so real incidents never show demo counts.
export function deriveDemoScope(observations) {
  const demo = (observations || []).filter((item) => item && item.data && item.data.demo === true);
  if (!demo.length) return null;

  const sorted = demo
    .slice()
    .sort((a, b) =>
      String(b.observedAt || b.fetchedAt || '').localeCompare(String(a.observedAt || a.fetchedAt || ''))
    );
  const latest = sorted[0];
  const data = latest.data || {};

  return {
    demo: true,
    scenario: data.scenario || null,
    scenarioLabel: data.scenarioLabel || null,
    failureLayer: data.failureLayer || null,
    affectedMeters: toNumber(data.affectedMeters),
    affectedBuildings: toNumber(data.affectedBuildings),
    affectedAccounts: toNumber(data.affectedAccounts),
    billingExposure: toNumber(data.billingExposure),
    currency: data.currency || null,
    readingsAgeMinutes: toNumber(data.readingsAgeMinutes),
    staleMinutes: toNumber(data.staleMinutes),
    rejectedPercent: toNumber(data.rejectedPercent),
    rejectedAccounts: toNumber(data.rejectedAccounts),
    delayedInvoices: toNumber(data.delayedInvoices),
    declinedPayments: toNumber(data.declinedPayments),
    affectedUsers: toNumber(data.affectedUsers),
    settlementDelayMinutes: toNumber(data.settlementDelayMinutes),
    note: data.note || null,
    observedAt: latest.observedAt || latest.fetchedAt || null,
  };
}
