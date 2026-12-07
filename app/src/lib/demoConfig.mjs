// Site-configurable demo defaults. Set SG_DEMO_RUNBOOK_PAGE_ID to a Confluence page
// that exists on the target site; runbook fetch fails gracefully if it does not.
export const DEMO_COMPANY = 'AquaFlow';
export const DEMO_PROJECT_KEY = 'AQF';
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
  'Meter Operations': { group: 'aqf-iot', skills: ['iot', 'smart meters', 'field telemetry'] },
  'Field Hardware': { group: 'aqf-hardware', skills: ['hardware', 'gateways', 'field devices'] },
  'IoT Connectivity': { group: 'aqf-iot', skills: ['iot', 'networking', 'connectivity'] },
  'Platform Ingestion': { group: 'aqf-data', skills: ['ingestion', 'data pipelines'] },
  'Platform Data': { group: 'aqf-data', skills: ['readings', 'data quality'] },
  'Billing Platform': { group: 'aqf-data', skills: ['consumption calculation'] },
  'Billing Operations': { group: 'aqf-billing', skills: ['billing', 'reconciliation'] },
  'Billing Communications': { group: 'aqf-billing', skills: ['invoices', 'billing communication'] },
  'Customer Accounts': { group: 'aqf-billing', skills: ['tenant ledger', 'accounts'] },
  'Customer Care': { group: 'aqf-customer-care', skills: ['customer communication', 'support'] },
  'Customer Support': { group: 'aqf-customer-care', skills: ['customer communication', 'support'] },
  'Mobile App': { group: 'aqf-mobile', skills: ['mobile app', 'customer experience'] },
  'Web Portal': { group: 'aqf-web', skills: ['web portal', 'customer experience'] },
  'Payments Operations': { group: 'aqf-payments', skills: ['payments', 'settlement'] },
};

export function teamFor(teamRef) {
  return (teamRef && TEAM_DIRECTORY[teamRef]) || null;
}
