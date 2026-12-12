// Site-configurable demo defaults. Set SG_DEMO_RUNBOOK_PAGE_ID to a Confluence page
// that exists on the target site; runbook fetch fails gracefully if it does not.
export const DEMO_COMPANY = 'SmartAd';
export const DEMO_PROJECT_KEY = 'SMAD';
export const DEMO_RUNBOOK_PAGE_ID = process.env.SG_DEMO_RUNBOOK_PAGE_ID || '3473409';

function parseRunbookPages() {
  try {
    const parsed = JSON.parse(process.env.SG_DEMO_RUNBOOK_PAGES || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export const DEMO_RUNBOOK_PAGES = parseRunbookPages();

export function runbookPageFor(layerId) {
  return DEMO_RUNBOOK_PAGES[layerId] || DEMO_RUNBOOK_PAGE_ID;
}

// Deterministic department directory used for assignment and skills. Team/role
// names in asset mappings and task templates map to a Jira group and skill tags.
export const TEAM_DIRECTORY = {
  'Field Operations': { group: 'sad-field-ops', skills: ['field service', 'displays', 'power', 'player hardware'] },
  'Monitoring & Proof-of-Play': { group: 'sad-monitoring', skills: ['telemetry', 'proof-of-play', 'reconciliation'] },
  'Platform Engineering': { group: 'sad-platform', skills: ['campaign app', 'apis', 'payments'] },
  'Campaign Review': { group: 'sad-campaign-review', skills: ['advertiser vetting', 'content policy', 'review criteria'] },
  'Marketing Communications': { group: 'sad-marketing-comms', skills: ['client communication', 'service credits', 'notices'] },
  'Playout Scheduling': { group: 'sad-platform', skills: ['playout scheduling', 'ad delivery'] },
};

export function teamFor(teamRef) {
  return (teamRef && TEAM_DIRECTORY[teamRef]) || null;
}
