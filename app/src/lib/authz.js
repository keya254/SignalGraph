import api, { route } from '@forge/api';

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

// Admin onboarding mutates tenant-wide source secrets and routing, so it must be
// restricted to Jira administrators. Evaluated against the signed-in user.
export async function currentUserCanAdminister() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
    if (!res.ok) return false;
    const json = await readJson(res);
    const admin = json && json.permissions && json.permissions.ADMINISTER;
    return Boolean(admin && admin.havePermission);
  } catch {
    return false;
  }
}

export async function requireAdmin() {
  if (!(await currentUserCanAdminister())) {
    throw new Error('forbidden_admin_required');
  }
  return true;
}

// Full-page incident data must respect the current user's Jira permissions.
// Asking as the user also covers project-level issue security.
export async function currentUserCanViewIssue(issueKey) {
  const key = String(issueKey || '').trim().toUpperCase();
  if (!ISSUE_KEY_RE.test(key)) return false;
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=key`);
    return res.ok;
  } catch {
    return false;
  }
}
