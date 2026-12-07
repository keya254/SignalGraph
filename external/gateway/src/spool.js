import { JsonFile, appendJsonLine } from './jsonStore.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Durable, bounded delivery spool. Each accepted event is persisted before any
// delivery attempt, so a crash/restart retries the same eventId (Forge treats an
// exact retry as a 200 duplicate) instead of losing or duplicating the event.
export class Spool {
  constructor({
    path,
    deadLetterPath,
    maxRecords = 1000,
    maxAgeMs = 7 * DAY_MS,
    now = Date.now,
  }) {
    this.store = new JsonFile(path, () => ({ records: [] }));
    this.deadLetterPath = deadLetterPath;
    this.maxRecords = maxRecords;
    this.maxAgeMs = maxAgeMs;
    this.now = now;
  }

  async init() {
    const data = await this.store.init();
    if (!data || !Array.isArray(data.records)) this.store.data = { records: [] };
    await this.#prune();
    return this;
  }

  records() {
    return this.store.data.records;
  }

  async add(event, { monitorId } = {}) {
    const at = this.now();
    const id = `${monitorId || 'monitor'}:${event.eventId}`;
    const existing = this.store.data.records.find((record) => record.id === id);
    if (existing) return existing;

    const record = {
      id,
      monitorId: monitorId || null,
      event,
      enqueuedAt: at,
      attempts: 0,
      nextAttemptAt: at,
      lastError: null,
    };
    this.store.data.records.push(record);
    await this.#prune();
    await this.store.save();
    return record;
  }

  async due(now = this.now()) {
    return this.store.data.records
      .filter((record) => (record.nextAttemptAt || 0) <= now)
      .sort((a, b) => (a.nextAttemptAt || 0) - (b.nextAttemptAt || 0));
  }

  async update(id, patch) {
    const record = this.store.data.records.find((item) => item.id === id);
    if (!record) return null;
    Object.assign(record, patch);
    await this.store.save();
    return record;
  }

  async remove(id) {
    const before = this.store.data.records.length;
    this.store.data.records = this.store.data.records.filter((record) => record.id !== id);
    if (this.store.data.records.length !== before) await this.store.save();
  }

  async deadLetter(id, reason, now = this.now()) {
    const record = this.store.data.records.find((item) => item.id === id);
    if (!record) return null;
    this.store.data.records = this.store.data.records.filter((item) => item.id !== id);
    const entry = {
      ...record,
      deadLetteredAt: new Date(now).toISOString(),
      reason: String(reason || 'unknown').slice(0, 500),
    };
    await appendJsonLine(this.deadLetterPath, entry);
    await this.store.save();
    return entry;
  }

  async stats(now = this.now()) {
    const records = this.store.data.records;
    return {
      pending: records.length,
      due: records.filter((record) => (record.nextAttemptAt || 0) <= now).length,
      oldestEnqueuedAt: records.length ? Math.min(...records.map((r) => r.enqueuedAt || now)) : null,
    };
  }

  async #prune() {
    const now = this.now();
    const expired = this.store.data.records.filter(
      (record) => now - (record.enqueuedAt || now) > this.maxAgeMs
    );
    for (const record of expired) {
      await appendJsonLine(this.deadLetterPath, {
        ...record,
        deadLetteredAt: new Date(now).toISOString(),
        reason: 'spool_expired',
      });
    }
    if (expired.length) {
      const expiredIds = new Set(expired.map((record) => record.id));
      this.store.data.records = this.store.data.records.filter((r) => !expiredIds.has(r.id));
    }

    while (this.store.data.records.length > this.maxRecords) {
      const dropped = this.store.data.records.shift();
      await appendJsonLine(this.deadLetterPath, {
        ...dropped,
        deadLetteredAt: new Date(now).toISOString(),
        reason: 'spool_overflow',
      });
    }
  }
}
