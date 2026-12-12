import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { env, envInt, requiredEnv } from './config.js';
import { deliverOnce } from './deliver.js';
import { writeJsonLines } from './jsonStore.js';

// Operator replay tool for dead-lettered spool records.
//
//   node src/replay.js --list
//   node src/replay.js --dry-run [--event-id <eventId>] [--limit N]
//   node src/replay.js [--event-id <eventId>] [--limit N]
//
// Replays the *original* event (same eventId) with a fresh signature, so
// Forge treats an exact retry of an already-accepted event as a duplicate
// (200) rather than a second incident. Entries are removed from the
// dead-letter file only after a successful delivery; failures stay put.
//
// Run this while the gateway is stopped: the dead-letter file is rewritten
// atomically, which would race with a running gateway appending to it.

export async function readDeadLetters(deadLetterPath) {
  let raw;
  try {
    raw = await fs.readFile(deadLetterPath, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { entries: [], skipped: 0 };
    throw e;
  }
  const entries = [];
  let skipped = 0;
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || !parsed.event || !parsed.event.eventId) {
        skipped += 1;
        continue;
      }
      entries.push(parsed);
    } catch {
      skipped += 1;
    }
  }
  return { entries, skipped };
}

export function selectForReplay(entries, { eventId, id, limit } = {}) {
  let selected = entries.filter(
    (entry) =>
      (!eventId || entry.event.eventId === eventId) && (!id || entry.id === id)
  );
  if (limit != null) {
    if (!Number.isInteger(limit) || limit < 0) throw new Error('invalid_limit');
    selected = selected.slice(0, limit);
  }
  return selected;
}

// Deliver selected entries once each. `deliver` is injected for tests and
// defaults to the real signed Forge delivery. Returns per-entry results and
// the entries that remain in the dead-letter file (all of them on dry-run).
export async function replayDeadLetters(entries, { deliver, dryRun = false, ...filter } = {}) {
  const selected = selectForReplay(entries, filter);
  const selectedSet = new Set(selected);
  const results = [];
  const delivered = new Set();

  for (const entry of selected) {
    if (dryRun) {
      results.push({ id: entry.id, eventId: entry.event.eventId, ok: true, dryRun: true });
      continue;
    }
    const outcome = await deliver(entry.event);
    const ok = Boolean(outcome && outcome.ok);
    if (ok) delivered.add(entry);
    results.push({
      id: entry.id,
      eventId: entry.event.eventId,
      ok,
      status: outcome && outcome.status,
      error: ok ? undefined : (outcome && (outcome.error || `http_${outcome.status}`)) || 'delivery_failed',
    });
  }

  const remaining = dryRun ? entries : entries.filter((entry) => !selectedSet.has(entry) || !delivered.has(entry));
  return { results, remaining, deliveredCount: delivered.size, selectedCount: selected.length };
}

export function summarizeEntry(entry) {
  return {
    id: entry.id,
    eventId: entry.event && entry.event.eventId,
    monitorId: entry.monitorId || null,
    reason: entry.reason || null,
    attempts: entry.attempts || 0,
    deadLetteredAt: entry.deadLetteredAt || null,
  };
}

function parseArgs(argv) {
  const args = { list: false, dryRun: false, eventId: undefined, id: undefined, limit: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--list') args.list = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--event-id') args.eventId = argv[++i];
    else if (arg === '--id') args.id = argv[++i];
    else if (arg === '--limit') args.limit = Number.parseInt(argv[++i], 10);
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`unknown_arg:${arg}`);
  }
  if ((args.eventId === undefined && argv.includes('--event-id')) || (args.id === undefined && argv.includes('--id'))) {
    throw new Error('missing_filter_value');
  }
  return args;
}

const USAGE = `Usage: node src/replay.js [--list | --dry-run] [--event-id <eventId>] [--id <spoolId>] [--limit N]
Requires SG_INTAKE_URL, SG_SOURCE_ID, SG_KEY_ID, SG_SECRET_BASE64 (same as the gateway).
Stop the gateway before replaying so the dead-letter rewrite cannot race appends.`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }

  const dataDir = env('SG_DATA_DIR', path.join(process.cwd(), 'data'));
  const deadLetterPath = env('SG_DEAD_LETTER_PATH', path.join(dataDir, 'dead-letter.jsonl'));
  const { entries, skipped } = await readDeadLetters(deadLetterPath);

  if (args.list) {
    for (const entry of entries) console.log(JSON.stringify(summarizeEntry(entry)));
    console.log(JSON.stringify({ msg: 'dead_letter_list', count: entries.length, skipped }));
    return;
  }

  const delivery = {
    intakeUrl: requiredEnv('SG_INTAKE_URL'),
    source: requiredEnv('SG_SOURCE_ID'),
    keyId: requiredEnv('SG_KEY_ID'),
    secret: requiredEnv('SG_SECRET_BASE64'),
    timeoutMs: envInt('SG_DELIVERY_TIMEOUT_MS', 60000, { min: 1000, max: 180000 }),
    maxResponseBytes: envInt('SG_DELIVERY_MAX_RESPONSE_BYTES', 64 * 1024, { min: 1024, max: 1024 * 1024 }),
  };

  const { results, remaining, deliveredCount, selectedCount } = await replayDeadLetters(entries, {
    deliver: (event) => deliverOnce(delivery, event),
    dryRun: args.dryRun,
    eventId: args.eventId,
    id: args.id,
    limit: args.limit,
  });

  if (!args.dryRun && deliveredCount > 0) {
    await writeJsonLines(deadLetterPath, remaining);
  }
  for (const result of results) console.log(JSON.stringify({ msg: 'replay_result', ...result }));
  console.log(
    JSON.stringify({
      msg: 'replay_summary',
      dryRun: args.dryRun,
      selected: selectedCount,
      delivered: deliveredCount,
      remaining: remaining.length,
      skippedMalformed: skipped,
    })
  );
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((e) => {
    console.error(JSON.stringify({ msg: 'replay_failed', error: String((e && e.message) || e) }));
    process.exit(1);
  });
}
