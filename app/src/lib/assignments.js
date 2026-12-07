import api, { route } from '@forge/api';
import * as repo from './repo';
import { AVAILABILITY_TIMEOUT_MS, filterByAvailability } from './availability.mjs';

// Deterministic, auditable assignment helpers. Group members are real Jira users;
// selection is round-robin. This is NOT an availability/on-call system: wire a
// verified schedule source before claiming someone is "on call".

const BOT_RE = /bot|automation|integration|provision/i;

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function isHuman(user) {
  return Boolean(
    user &&
      user.accountType === 'atlassian' &&
      user.accountId &&
      !BOT_RE.test(String(user.displayName || ''))
  );
}

function person(user) {
  return {
    accountId: user.accountId,
    displayName: user.displayName || null,
    emailAddress: user.emailAddress || null,
  };
}

export async function getGroupMembers(groupName) {
  if (!groupName) return [];
  try {
    const res = await api
      .asApp()
      .requestJira(
        route`/rest/api/3/group/member?groupname=${encodeURIComponent(groupName)}&maxResults=50&includeInactiveUsers=false`
      );
    if (!res.ok) return [];
    const json = await readJson(res);
    return (json.values || []).filter(isHuman).map(person);
  } catch (e) {
    console.error('[assignments] group_members_failed', groupName, String(e));
    return [];
  }
}

export async function resolveAccountIdByEmail(email) {
  if (!email) return null;
  const needle = String(email).trim().toLowerCase();
  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/user/search?query=${encodeURIComponent(needle)}&maxResults=50`);
    if (!res.ok) return null;
    const users = await readJson(res);
    const match = (Array.isArray(users) ? users : []).find(
      (user) => isHuman(user) && String(user.emailAddress || '').toLowerCase() === needle
    );
    return match ? person(match) : null;
  } catch (e) {
    console.error('[assignments] email_lookup_failed', String(e));
    return null;
  }
}

async function fetchAvailability(groupName, members) {
  const url = process.env.SG_AVAILABILITY_URL;
  if (!url) return { filtered: null, provider: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AVAILABILITY_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.SG_AVAILABILITY_TOKEN
          ? { authorization: `Bearer ${process.env.SG_AVAILABILITY_TOKEN}` }
          : {}),
      },
      body: JSON.stringify({ group: groupName, members: members.map((member) => member.accountId) }),
      signal: controller.signal,
    });
    if (!res.ok) return { filtered: null, provider: `http_${res.status}` };
    return { filtered: filterByAvailability(members, await res.json()), provider: 'configured' };
  } catch (e) {
    console.error('[assignments] availability_failed', String(e));
    return { filtered: null, provider: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

export async function pickGroupAssignee(groupName) {
  const members = await getGroupMembers(groupName);
  if (members.length === 0) return { assignee: null, members, availabilityUsed: false };
  const availability = await fetchAvailability(groupName, members);
  const candidates = availability.filtered || members;
  const counter = await repo.nextAssignmentCounter(groupName);
  const assignee = candidates[counter % candidates.length];
  return {
    assignee,
    members,
    availabilityUsed: Boolean(availability.filtered),
    availabilityProvider: availability.provider,
  };
}

export async function resolveAssignment({
  ownerAccountId,
  ownerEmail,
  assigneeGroup,
  watcherGroups,
  watcherEmails,
  skills,
} = {}) {
  const rationale = [];
  let assignee = null;

  if (ownerAccountId) {
    assignee = { accountId: ownerAccountId, displayName: null, emailAddress: null };
    rationale.push('configured ownerAccountId');
  } else if (ownerEmail) {
    assignee = await resolveAccountIdByEmail(ownerEmail);
    if (assignee) rationale.push(`resolved ownerEmail ${ownerEmail}`);
  } else if (assigneeGroup) {
    const picked = await pickGroupAssignee(assigneeGroup);
    assignee = picked.assignee;
    if (assignee) {
      rationale.push(
        picked.availabilityUsed
          ? `availability provider selected from group ${assigneeGroup} (not an on-call guarantee)`
          : `round-robin member of group ${assigneeGroup} (not an availability signal)`
      );
    } else {
      rationale.push(`no human members found in group ${assigneeGroup}`);
    }
  }

  const watcherMap = new Map();
  const remember = (p) => {
    if (p && p.accountId) watcherMap.set(p.accountId, p);
  };
  if (assigneeGroup) {
    for (const member of await getGroupMembers(assigneeGroup)) remember(member);
  }
  for (const groupName of watcherGroups || []) {
    for (const member of await getGroupMembers(groupName)) remember(member);
  }
  for (const email of watcherEmails || []) {
    remember(await resolveAccountIdByEmail(email));
  }
  if (assignee) watcherMap.delete(assignee.accountId);

  return {
    assignee,
    watchers: Array.from(watcherMap.values()).slice(0, 20),
    skills: Array.isArray(skills) ? skills : [],
    rationale: rationale.join('; ') || 'no assignment configured',
  };
}

export async function addWatchers(issueKey, accountIds) {
  const unique = Array.from(new Set((accountIds || []).filter(Boolean))).slice(0, 20);
  let added = 0;
  for (const accountId of unique) {
    try {
      const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/watchers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(accountId),
      });
      if (res.ok) added += 1;
    } catch (e) {
      console.error('[assignments] watcher_failed', issueKey, accountId, String(e));
    }
  }
  return added;
}
