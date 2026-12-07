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
