import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { GatewayConfigSchema } from '../src/schema.js';
import { loadConfig } from '../src/config.js';
import {
  assertSafeRedirect,
  assertSafeUrl,
  hostMatchesAllowlist,
  resolveSameOrigin,
} from '../src/urlGuard.js';
import { fetchLimited } from '../src/http.js';
import { Spool } from '../src/spool.js';
import { MonitorState } from '../src/state.js';
import { backoffDelay, deliverOnce } from '../src/deliver.js';
import { readDeadLetters, replayDeadLetters, selectForReplay } from '../src/replay.js';

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'sg-gateway-'));
}

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('config schema accepts the example and rejects invalid monitors', () => {
  const base = { id: 'h', type: 'http_health', assetId: 'svc', url: 'https://example.com/health' };
  assert.equal(GatewayConfigSchema.parse({ monitors: [base] }).monitors.length, 1);

  assert.throws(() => GatewayConfigSchema.parse({ monitors: [{ ...base, url: 'ftp://example.com' }] }));
  assert.throws(() =>
    GatewayConfigSchema.parse({ monitors: [{ ...base, url: 'https://user:pass@example.com' }] })
  );
  assert.throws(() => GatewayConfigSchema.parse({ monitors: [{ ...base, timeoutMs: 1 }] }));
  assert.throws(() => GatewayConfigSchema.parse({ monitors: [{ ...base, id: 'bad id!' }] }));
  assert.throws(() =>
    GatewayConfigSchema.parse({ monitors: [{ id: 'd', type: 'dependency_version', assetId: 'svc' }] })
  );
  assert.throws(() => GatewayConfigSchema.parse({ monitors: [{ ...base, extra: true }] }));
});

test('loadConfig reports validation errors and reads valid files', async () => {
  const dir = await tempDir();
  const good = path.join(dir, 'good.json');
  const bad = path.join(dir, 'bad.json');
  await fs.writeFile(
    good,
    JSON.stringify({
      monitors: [{ id: 'h', type: 'http_health', assetId: 'svc', url: 'https://example.com' }],
    })
  );
  await fs.writeFile(bad, JSON.stringify({ monitors: [{ id: 'h', type: 'http_health', assetId: 'svc' }] }));

  assert.equal(loadConfig(good).monitors.length, 1);
  assert.throws(() => loadConfig(bad), /config_invalid/);
});

test('SSRF guard blocks private/metadata/scheme/credential targets', () => {
  assert.throws(() => assertSafeUrl('http://127.0.0.1/'), /private_network/);
  assert.throws(() => assertSafeUrl('http://10.0.0.5/'), /private_network/);
  assert.throws(() => assertSafeUrl('http://localhost/'), /blocked_host/);
  assert.throws(() => assertSafeUrl('http://169.254.169.254/latest/meta-data'), /blocked_host/);
  assert.throws(() => assertSafeUrl('http://metadata.google.internal/'), /blocked_host/);
  assert.throws(() => assertSafeUrl('file:///etc/passwd'), /scheme/);
  assert.throws(() => assertSafeUrl('https://user:pass@example.com/'), /credentials/);

  assert.equal(assertSafeUrl('https://example.com/health').hostname, 'example.com');
  assert.equal(assertSafeUrl('http://10.0.0.5/', { allowPrivateNetwork: true }).hostname, '10.0.0.5');
  assert.throws(() => assertSafeUrl('http://169.254.169.254/', { allowPrivateNetwork: true }), /blocked_host/);
  assert.throws(
    () => assertSafeUrl('http://host.docker.internal/', { allowHosts: ['host.docker.internal'] }),
    /private_network/
  );
  assert.equal(
    assertSafeUrl('http://host.docker.internal/', {
      allowPrivateNetwork: true,
      allowHosts: ['host.docker.internal'],
    }).hostname,
    'host.docker.internal'
  );
});

test('allowlists, same-origin paths and redirect downgrades are enforced', () => {
  assert.equal(hostMatchesAllowlist('api.example.com', ['*.example.com']), true);
  assert.equal(hostMatchesAllowlist('example.com', ['*.example.com']), true);
  assert.equal(hostMatchesAllowlist('example.org', ['*.example.com']), false);
  assert.throws(() => assertSafeUrl('https://example.org', { allowHosts: ['*.example.com'] }), /host_not_allowed/);

  assert.equal(resolveSameOrigin('https://api.example.com/x', '/y').toString(), 'https://api.example.com/y');
  assert.throws(() => resolveSameOrigin('https://api.example.com/x', 'https://evil.example/y'), /cross_origin/);
  assert.throws(
    () => assertSafeRedirect('https://api.example.com/x', 'http://api.example.com/y'),
    /insecure_redirect/
  );
});

test('fetchLimited caps response size and refuses unapproved redirects', async () => {
  const monitor = { allowPrivateNetwork: true, timeoutMs: 2000, maxResponseBytes: 1024 };
  await withServer(
    (req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('x'.repeat(5000));
    },
    async (base) => {
      await assert.rejects(
        () => fetchLimited(`${base}/big`, monitor, { readBody: true }),
        /response_too_large/
      );
    }
  );

  await withServer(
    (req, res) => {
      res.writeHead(302, { location: '/next' });
      res.end();
    },
    async (base) => {
      await assert.rejects(() => fetchLimited(`${base}/start`, monitor, { readBody: false }), /redirect_not_allowed/);
      const returned = await fetchLimited(`${base}/start`, monitor, { readBody: false, redirect: 'return' });
      assert.equal(returned.status, 302);
    }
  );
});

test('spool persists, retries and dead-letters bounded records', async () => {
  const dir = await tempDir();
  const spoolPath = path.join(dir, 'spool.json');
  const deadPath = path.join(dir, 'dead-letter.jsonl');
  let now = 1000;
  const spool = await new Spool({ path: spoolPath, deadLetterPath: deadPath, maxRecords: 2, maxAgeMs: 1e12, now: () => now }).init();

  const first = await spool.add({ eventId: 'e1' }, { monitorId: 'm' });
  assert.equal(first.id, 'm:e1');
  assert.equal((await spool.due(now)).length, 1);

  await spool.add({ eventId: 'e2' }, { monitorId: 'm' });
  await spool.add({ eventId: 'e3' }, { monitorId: 'm' });
  const persisted = await new Spool({ path: spoolPath, deadLetterPath: deadPath, maxRecords: 2, maxAgeMs: 1e12, now: () => now }).init();
  assert.deepEqual(persisted.records().map((r) => r.event.eventId), ['e2', 'e3']);

  const dead = (await fs.readFile(deadPath, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(dead.length, 1);
  assert.equal(dead[0].reason, 'spool_overflow');

  await persisted.update('m:e2', { attempts: 2, nextAttemptAt: now + 5000 });
  assert.equal((await persisted.due(now + 1000)).map((r) => r.event.eventId).join(','), 'e3');
  await persisted.deadLetter('m:e3', 'http_400', now);
  assert.equal(persisted.records().length, 1);
  const deadAfter = (await fs.readFile(deadPath, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(deadAfter.at(-1).reason, 'http_400');
});

test('dead-letter replay reads entries, skips malformed lines, and only removes delivered entries', async () => {
  const dir = await tempDir();
  const deadPath = path.join(dir, 'dead-letter.jsonl');
  const entry = (eventId, reason = 'http_503') => ({
    id: `m:${eventId}`,
    monitorId: 'm',
    event: { eventId, source: 's' },
    enqueuedAt: 1000,
    attempts: 8,
    deadLetteredAt: '2026-12-07T00:00:00.000Z',
    reason,
  });
  await fs.writeFile(
    deadPath,
    [JSON.stringify(entry('e1')), 'not json', JSON.stringify({ nope: true }), JSON.stringify(entry('e2', 'http_400'))].join(
      '\n'
    ) + '\n'
  );

  assert.deepEqual(await readDeadLetters(path.join(dir, 'missing.jsonl')), { entries: [], skipped: 0 });
  const { entries, skipped } = await readDeadLetters(deadPath);
  assert.equal(entries.length, 2);
  assert.equal(skipped, 2);
  assert.deepEqual(selectForReplay(entries, { eventId: 'e2' }).map((e) => e.id), ['m:e2']);
  assert.equal(selectForReplay(entries, { limit: 1 }).length, 1);
  assert.throws(() => selectForReplay(entries, { limit: -1 }), /invalid_limit/);

  // Dry-run: no delivery attempted, nothing removed.
  let calls = 0;
  const dry = await replayDeadLetters(entries, {
    dryRun: true,
    deliver: async () => {
      calls += 1;
      return { ok: true, status: 202 };
    },
  });
  assert.equal(calls, 0);
  assert.equal(dry.selectedCount, 2);
  assert.equal(dry.remaining.length, 2);

  // Real run: e1 delivered (removed), e2 fails retryable (kept), order preserved.
  const seen = [];
  const real = await replayDeadLetters(entries, {
    deliver: async (event) => {
      seen.push(event.eventId);
      return event.eventId === 'e1' ? { ok: true, status: 202 } : { ok: false, status: 503, error: 'http_503' };
    },
  });
  assert.deepEqual(seen, ['e1', 'e2']);
  assert.equal(real.deliveredCount, 1);
  assert.deepEqual(real.remaining.map((e) => e.event.eventId), ['e2']);
  assert.equal(real.results[1].ok, false);
  assert.equal(real.results[1].error, 'http_503');

  // Filtered run leaves unselected entries untouched.
  const filtered = await replayDeadLetters(entries, {
    eventId: 'e2',
    deliver: async () => ({ ok: true, status: 200 }),
  });
  assert.deepEqual(filtered.remaining.map((e) => e.event.eventId), ['e1']);
});

test('monitor state emits transitions plus rate-limited heartbeats', async () => {
  const dir = await tempDir();
  const statePath = path.join(dir, 'state.json');
  const state = await new MonitorState({ path: statePath, heartbeatSeconds: 3600 }).init();

  assert.deepEqual(state.shouldEmit('m', 'open', undefined, 0), { emit: true, reason: 'first' });
  await state.record('m', 'open', 0);
  assert.equal(state.shouldEmit('m', 'open', undefined, 1000).emit, false);
  assert.deepEqual(state.shouldEmit('m', 'open', undefined, 3600 * 1000 + 1), {
    emit: true,
    reason: 'heartbeat',
  });
  assert.deepEqual(state.shouldEmit('m', 'recovered', undefined, 10), { emit: true, reason: 'transition' });

  await state.record('m', 'recovered', 10);
  const reloaded = await new MonitorState({ path: statePath, heartbeatSeconds: 3600 }).init();
  assert.equal(reloaded.shouldEmit('m', 'recovered', undefined, 11).emit, false);
});

test('backoff is exponential with bounded jitter', () => {
  assert.equal(backoffDelay(0, { baseMs: 1000, jitterRatio: 0, random: () => 0.5 }), 1000);
  assert.equal(backoffDelay(2, { baseMs: 1000, jitterRatio: 0.25, random: () => 0 }), 3000);
  assert.equal(backoffDelay(2, { baseMs: 1000, jitterRatio: 0.25, random: () => 1 }), 5000);
  assert.equal(backoffDelay(99, { baseMs: 1000, maxMs: 4000, jitterRatio: 0, random: () => 0.5 }), 4000);
});

test('delivery marks 4xx non-retryable and 5xx retryable', async () => {
  const cfg = {
    source: 's',
    keyId: 'k',
    secret: Buffer.from('secret').toString('base64'),
    timeoutMs: 2000,
  };
  const event = { eventId: 'e1', source: 's' };
  await withServer(
    (req, res) => {
      res.writeHead(202, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'accepted' }));
    },
    async (base) => {
      const out = await deliverOnce({ ...cfg, intakeUrl: `${base}/intake` }, event);
      assert.equal(out.ok, true);
      assert.equal(out.status, 202);
    }
  );
  await withServer(
    (req, res) => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end('{}');
    },
    async (base) => {
      const out = await deliverOnce({ ...cfg, intakeUrl: `${base}/intake` }, event);
      assert.equal(out.ok, false);
      assert.equal(out.retryable, false);
    }
  );
  await withServer(
    (req, res) => {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{}');
    },
    async (base) => {
      const out = await deliverOnce({ ...cfg, intakeUrl: `${base}/intake` }, event);
      assert.equal(out.ok, false);
      assert.equal(out.retryable, true);
    }
  );
});
