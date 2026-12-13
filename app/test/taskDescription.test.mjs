import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildTaskDescriptionAdf } from '../src/lib/taskDescription.mjs';

const adfText = (doc) => {
  const parts = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'text') parts.push(node.text);
    (node.content || []).forEach(walk);
  };
  walk(doc);
  return parts.join('\n');
};

const screenIncident = {
  key: 'SMAD-1',
  assetId: 'smartad-screen-01',
  summary: 'smartad-screen-01 (Kimathi Street, CBD) dark: no player heartbeat for 14 minutes, proof-of-play counters stalled',
  signalType: 'screen_heartbeat',
  severity: 'high',
  state: 'investigating',
  firstSeen: '2026-12-12T11:41:02Z',
  lastSeen: '2026-12-12T11:41:02Z',
  occurrenceCount: 1,
  slaDueAt: '2026-12-12T12:41:02Z',
  slaMinutes: 60,
  ruleId: 'smartad-screen-down',
  teamRef: 'Field Operations',
  assigneeDisplayName: 'Kevin Campbell',
};

test('screen task description carries what happened, affected asset and what to look for', () => {
  const doc = buildTaskDescriptionAdf({
    incident: screenIncident,
    taskSummary: 'Restore screen display and player heartbeat',
    assigneeDisplayName: 'Ryan Lee',
    teamRef: 'Field Operations',
    assetLocation: 'Kimathi Street, CBD',
    environment: 'production',
    evidence: {
      health: 'down',
      observationSummary: 'no heartbeat',
      facts: [{ key: 'playsConfirmedToday', label: 'Plays confirmed today', value: 0 }],
      adSchedule: [{ client: 'Zuri Bank', campaign: 'Savings Week', playsBookedToday: 96, window: '06:00–22:00' }],
      playsConfirmedToday: 0,
      expectedPlaysToday: 208,
    },
  });
  const text = adfText(doc);
  assert.match(text, /Restore screen display and player heartbeat — for incident SMAD-1/);
  assert.match(text, /What happened/);
  assert.match(text, /no player heartbeat for 14 minutes/);
  assert.match(text, /smartad-screen-01 \(Kimathi Street, CBD\)/);
  assert.match(text, /Savings Week \(Zuri Bank\) — 96 plays/);
  assert.match(text, /What to look for/);
  assert.match(text, /power and network connectivity at Kimathi Street, CBD/);
  assert.match(text, /proof-of-play is increasing again \(booked today: 208 plays, confirmed: 0\)/);
  assert.match(text, /prove power loss/);
  assert.match(text, /Assigned to: Ryan Lee/);
  assert.match(text, /Linked incident: SMAD-1/);
  assert.match(text, /How this clears/);
  assert.equal(doc.type, 'doc');
});

test('scheduler task guidance differs from screen guidance', () => {
  const doc = buildTaskDescriptionAdf({
    incident: { ...screenIncident, key: 'SMAD-9', assetId: 'smartad-playout-scheduler', signalType: 'scheduler_errors', summary: 'Playout scheduler failing to push playlists' },
    taskSummary: 'Restore playout scheduling and screen content push',
    evidence: { health: 'degraded', facts: [], adSchedule: [] },
  });
  const text = adfText(doc);
  assert.match(text, /playlist-push/);
  assert.match(text, /stale content means the push failed/);
  assert.doesNotMatch(text, /proof-of-play is increasing/);
});

test('custom instructions section appears only when they differ from the summary; no account ids', () => {
  const base = buildTaskDescriptionAdf({
    incident: screenIncident,
    taskSummary: 'Prepare apology and make-good notice for affected advertisers',
    instructions: 'Prepare apology and make-good notice for affected advertisers',
    requiresApproval: true,
    proposalId: 'prop-123',
    evidence: { health: 'down', facts: [], adSchedule: [] },
  });
  const baseText = adfText(base);
  assert.doesNotMatch(baseText, /Task instructions/);
  assert.match(baseText, /Created after human approval of proposal prop-123/);

  const withExtra = buildTaskDescriptionAdf({
    incident: screenIncident,
    taskSummary: 'Prepare apology and make-good notice for affected advertisers',
    instructions: 'Draft in the SmartAd tone, list make-good plays per advertiser.',
    requiresApproval: true,
    evidence: { health: 'down', facts: [], adSchedule: [] },
  });
  assert.match(adfText(withExtra), /Task instructions/);
  assert.match(adfText(withExtra), /Draft in the SmartAd tone/);
});
