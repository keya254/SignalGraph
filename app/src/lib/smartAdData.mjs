// SmartAd Media (synthetic demo) — a Nairobi digital-out-of-home advertising
// company. Advertisers submit campaigns through an app; submitted ads are
// reviewed against criteria (approve, or deny with the reason so the customer
// can fix and resubmit), then scheduled to SmartAd's 20 screens around Nairobi.
// Each screen has monitoring hardware: player heartbeat, display power, and
// proof-of-play counting (ads confirmed played per day). Pure data module.

export const SMARTAD_COMPANY = 'SmartAd';
export const CAMPAIGN_APP = 'smartad-campaign-app';
export const PLAYOUT_SCHEDULER = 'smartad-playout-scheduler';

export const SCREENS = [
  { id: 'smartad-screen-01', location: 'Kimathi Street, CBD' },
  { id: 'smartad-screen-02', location: 'Moi Avenue, CBD' },
  { id: 'smartad-screen-03', location: 'Kenyatta Avenue, CBD' },
  { id: 'smartad-screen-04', location: 'Westlands — Sarit Centre junction' },
  { id: 'smartad-screen-05', location: 'Riverside Drive' },
  { id: 'smartad-screen-06', location: 'Upper Hill — Hospital Road' },
  { id: 'smartad-screen-07', location: 'Ngong Road — Adams Arcade' },
  { id: 'smartad-screen-08', location: 'South B — Likoni Road' },
  { id: 'smartad-screen-09', location: 'Industrial Area — Enterprise Road' },
  { id: 'smartad-screen-10', location: 'Eastleigh — First Avenue' },
  { id: 'smartad-screen-11', location: 'Mombasa Road (Airport Rd)' },
  { id: 'smartad-screen-12', location: 'Mlolongo — Expressway Toll Plaza' },
  { id: 'smartad-screen-13', location: 'Thika Road — Roysambu' },
  { id: 'smartad-screen-14', location: 'Kasarani Interchange' },
  { id: 'smartad-screen-15', location: 'Ruaraka — Kiambu Road' },
  { id: 'smartad-screen-16', location: 'Gigiri — Village Market' },
  { id: 'smartad-screen-17', location: 'Karen Shopping Centre' },
  { id: 'smartad-screen-18', location: 'Langata — Wilson Airport turnoff' },
  { id: 'smartad-screen-19', location: 'Donholm — Phase 8' },
  { id: 'smartad-screen-20', location: 'Syokimau — SGR Station' },
];

export const screenById = (id) => SCREENS.find((s) => s.id === id) || null;

// The two screens taken down in the flagship scenario.
export const DOWN_SCREENS = ['smartad-screen-01', 'smartad-screen-11'];

// Ads scheduled today per screen (proof-of-play expectation). Values are
// synthetic demo data. Only screens with a defined schedule are used by the
// simulator scenarios; the remaining screens have no incident in the demo.
export const AD_SCHEDULES = {
  'smartad-screen-01': [
    { client: 'Zuri Bank', campaign: 'Savings Week', playsBookedToday: 96, valueKES: 145000, window: '06:00–22:00' },
    { client: 'Nairobi Coffee Co.', campaign: 'First Sip Morning', playsBookedToday: 64, valueKES: 58000, window: '06:00–10:00' },
    { client: 'Twiga Insurance', campaign: 'Cover the Journey', playsBookedToday: 48, valueKES: 72000, window: '07:00–19:00' },
  ],
  'smartad-screen-11': [
    { client: 'Savanna Motors', campaign: 'Test Drive Weekend', playsBookedToday: 120, valueKES: 210000, window: '06:00–22:00' },
    { client: 'Moko Furniture', campaign: 'Home Refresh Sale', playsBookedToday: 80, valueKES: 96000, window: '08:00–20:00' },
    { client: 'Orbit Telecom', campaign: '5G Everywhere', playsBookedToday: 72, valueKES: 132000, window: '06:00–22:00' },
  ],
};

export const scheduleTotals = (ads = []) => ({
  expectedPlaysToday: ads.reduce((sum, ad) => sum + (ad.playsBookedToday || 0), 0),
  exposureKES: ads.reduce((sum, ad) => sum + (ad.valueKES || 0), 0),
  clients: [...new Set(ads.map((ad) => ad.client))],
});

// Evidence counters that must read zero on a recovery event — otherwise a
// recovered incident's briefing still shows the failure magnitudes.
export const RECOVERY_COUNTER_KEYS = [
  'pendingApplications',
  'oldestApplicationMinutes',
  'applicationsAwaitingInfo',
  'failedSubmissionsLastHour',
  'submissionErrorRatePercent',
  'screensWithoutNewPlaylist',
];

export function recoveryCounterPatch(evidence = {}) {
  const patch = {};
  for (const key of RECOVERY_COUNTER_KEYS) {
    if (key in evidence) patch[key] = 0;
  }
  return patch;
}

// Campaign review criteria shown to applicants (approve / deny-with-reason).
export const REVIEW_CRITERIA = [
  'Creative is 16:9 and at most 15 seconds',
  'Brand rights and music licences cleared',
  'Campaign budget funded (payment confirmed)',
  'Content complies with advertising standards (no misleading claims)',
  'Flight dates and dayparting are valid',
];
