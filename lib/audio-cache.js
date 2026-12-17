import fs from 'node:fs';
import path from 'node:path';
import { Transform, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Complete audio files only: partial/failed downloads are never playable cache hits.
export class AudioCache {
  constructor(directory, { maxBytes = 256 * 1024 ** 2, maxFileBytes = 32 * 1024 ** 2, ttl = 24 * 3600e3 } = {}) {
    this.directory = directory;
    this.maxBytes = maxBytes;
    this.maxFileBytes = Math.min(maxFileBytes, maxBytes);
    this.ttl = ttl;
    this.pending = new Map();
    this.entries = new Map();
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    for (const file of fs.readdirSync(directory)) {
      if (!file.endsWith('.json')) continue;
      try {
        const key = file.slice(0, -5), meta = JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
        const stat = fs.statSync(this.filename(key));
        if (stat.size === meta.size) this.entries.set(key, { ...meta, used: stat.mtimeMs });
      } catch {}
    }
    this.prune();
  }
  filename(key) {
    if (!/^[\w-]{1,80}$/.test(key)) throw new Error('Invalid audio cache key');
    return path.join(this.directory, key + '.audio');
  }
  remove(key) {
    this.entries.delete(key);
    for (const suffix of ['.audio', '.json']) fs.rmSync(path.join(this.directory, key + suffix), { force: true });
  }
  get(key) {
    const meta = this.entries.get(key);
    if (!meta) return null;
    if (Date.now() - meta.created > this.ttl || !fs.existsSync(this.filename(key))) { this.remove(key); return null; }
    meta.used = Date.now();
    return { ...meta, path: this.filename(key) };
  }
  prune() {
    let total = 0;
    for (const [key, meta] of this.entries) {
      if (Date.now() - meta.created > this.ttl) this.remove(key);
      else total += meta.size;
    }
    for (const [key, meta] of [...this.entries].sort((a, b) => a[1].used - b[1].used)) {
      if (total <= this.maxBytes) break;
      this.remove(key); total -= meta.size;
    }
  }
  ensure(key, getResponse) {
    const hit = this.get(key);
    if (hit) return Promise.resolve(hit);
    if (this.pending.has(key)) return this.pending.get(key);
    const task = this.download(key, getResponse).finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }
  async download(key, getResponse) {
    const filename = this.filename(key), temporary = filename + '.part';
    try {
      const response = await getResponse();
      if (!response.ok || !response.body) throw new Error('Audio preload failed');
      const expected = Number(response.headers.get('content-length')) || 0;
      const range = response.headers.get('content-range');
      if ((range && !/^bytes 0-(\d+)\/(\d+)$/.test(range)) || (range && Number(range.match(/\/(\d+)$/)[1]) !== expected)) {
        await response.body.cancel(); throw new Error('Incomplete audio response');
      }
      if (expected > this.maxFileBytes) { await response.body.cancel(); throw new Error('Track exceeds preload limit'); }
      let size = 0;
      const limit = new Transform({ transform: (chunk, encoding, done) => {
        size += chunk.length;
        done(size > this.maxFileBytes ? new Error('Track exceeds preload limit') : null, chunk);
      } });
      await pipeline(Readable.fromWeb(response.body), limit, fs.createWriteStream(temporary, { mode: 0o600 }));
      if (!size || (expected && expected !== size)) throw new Error('Incomplete audio download');
      const meta = { size, type: response.headers.get('content-type') || 'audio/mp4', created: Date.now(), used: Date.now() };
      fs.renameSync(temporary, filename);
      fs.writeFileSync(path.join(this.directory, key + '.json'), JSON.stringify(meta), { mode: 0o600 });
      this.entries.set(key, meta);
      this.prune();
      return this.get(key);
    } finally { fs.rmSync(temporary, { force: true }); }
  }
}
