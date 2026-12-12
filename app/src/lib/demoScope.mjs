const toNumber = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;


const toText = (value, max = 120) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

// Bounded, typed ad-schedule passthrough (client/campaign names + counts only).
function sanitizeAdSchedule(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((ad) => ad && typeof ad === 'object')
    .slice(0, 8)
    .map((ad) => ({
      client: toText(ad.client),
      campaign: toText(ad.campaign),
      playsBookedToday: toNumber(ad.playsBookedToday),
      valueKES: toNumber(ad.valueKES),
      window: toText(ad.window, 40),
    }))
    .filter((ad) => ad.client || ad.campaign);
}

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
    settlementDelayMinutes: toNumber(data.settlementDelayMinutes),
    affectedUsers: toNumber(data.affectedUsers),
    screenLocation: typeof data.screenLocation === 'string' ? data.screenLocation : null,
    expectedPlaysToday: toNumber(data.expectedPlaysToday),
    playsConfirmedToday: toNumber(data.playsConfirmedToday),
    pendingApplications: toNumber(data.pendingApplications),
    oldestApplicationMinutes: toNumber(data.oldestApplicationMinutes),
    failedSubmissionsLastHour: toNumber(data.failedSubmissionsLastHour),
    submissionErrorRatePercent: toNumber(data.submissionErrorRatePercent),
    adSchedule: sanitizeAdSchedule(data.adSchedule),
    note: data.note || null,
    observedAt: latest.observedAt || latest.fetchedAt || null,
  };
}
