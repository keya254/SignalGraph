import { promises as fs } from 'node:fs';
import path from 'node:path';

// Small atomic JSON file store with serialized writes. Used for the durable
// delivery spool and monitor state so restarts do not lose accepted work.
export class JsonFile {
  constructor(filePath, fallbackFactory = () => ({})) {
    this.path = filePath;
    this.fallbackFactory = fallbackFactory;
    this.data = null;
    this.chain = Promise.resolve();
  }

  async init() {
    try {
      const raw = await fs.readFile(this.path, 'utf8');
      this.data = JSON.parse(raw);
    } catch (e) {
      if (e && e.code !== 'ENOENT') throw e;
      this.data = this.fallbackFactory();
    }
    return this.data;
  }

  async save() {
    this.chain = this.chain.then(() => this.#write());
    return this.chain;
  }

  async #write() {
    await fs.mkdir(path.dirname(this.path), { recursive: true });
    const tmp = `${this.path}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.data));
    await fs.rename(tmp, this.path);
  }
}

export async function appendJsonLine(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(filePath, `${JSON.stringify(value)}\n`);
}

// Atomically replace a JSONL file with the given entries (one JSON object per
// line). Used by the dead-letter replay tool to remove delivered entries
// without a partial-write window. An empty list truncates the file.
export async function writeJsonLines(filePath, entries) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  const body = entries.map((entry) => JSON.stringify(entry)).join('\n');
  await fs.writeFile(tmp, body ? `${body}\n` : '');
  await fs.rename(tmp, filePath);
}
