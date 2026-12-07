import { JsonFile } from './jsonStore.js';

// Remembers the last emitted status per monitor so the gateway emits on state
// transitions only, with an optional rate-limited heartbeat for unchanged state.
export class MonitorState {
  constructor({ path, heartbeatSeconds = 6 * 60 * 60, now = Date.now }) {
    this.store = new JsonFile(path, () => ({ monitors: {} }));
    this.heartbeatSeconds = heartbeatSeconds;
    this.now = now;
  }

  async init() {
    const data = await this.store.init();
    if (!data || typeof data.monitors !== 'object' || data.monitors === null) {
      this.store.data = { monitors: {} };
    }
    return this;
  }

  shouldEmit(monitorId, status, heartbeatSeconds, now = this.now()) {
    const entry = this.store.data.monitors[monitorId];
    if (!entry || entry.lastStatus !== status) {
      return { emit: true, reason: entry ? 'transition' : 'first' };
    }
    const heartbeat = heartbeatSeconds === undefined ? this.heartbeatSeconds : heartbeatSeconds;
    if (heartbeat > 0 && now - (entry.lastEmittedAt || 0) >= heartbeat * 1000) {
      return { emit: true, reason: 'heartbeat' };
    }
    return { emit: false, reason: 'unchanged' };
  }

  async record(monitorId, status, now = this.now()) {
    this.store.data.monitors[monitorId] = {
      lastStatus: status,
      lastEmittedAt: now,
    };
    await this.store.save();
  }
}
