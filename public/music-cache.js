// Keep a few decoded-ready object URLs. Disk caching happens on the local server.
export class MusicPreloader {
  constructor({ fetcher = (...args) => fetch(...args), urls = URL, maxBytes = 64 * 1024 ** 2, maxTracks = 4 } = {}) {
    this.fetcher = fetcher; this.urls = urls;
    this.maxBytes = maxBytes; this.maxTracks = maxTracks;
    this.entries = new Map(); this.pending = new Map();
    this.active = null;
  }
  get(id) {
    const entry = this.entries.get(id);
    if (!entry) return null;
    this.entries.delete(id); this.entries.set(id, entry);
    return entry.url;
  }
  pin(id) { this.active = id; this.trim(); }
  trim() {
    let bytes = [...this.entries.values()].reduce((n, e) => n + e.size, 0);
    for (const [id, entry] of this.entries) {
      if (this.entries.size <= this.maxTracks && bytes <= this.maxBytes) break;
      if (id === this.active) continue;
      this.urls.revokeObjectURL(entry.url); this.entries.delete(id); bytes -= entry.size;
    }
  }
  warm(id) {
    if (!id || !/^[\w-]{11}$/.test(id)) return Promise.resolve(null);
    const hit = this.get(id);
    if (hit) return Promise.resolve(hit);
    if (this.pending.has(id)) return this.pending.get(id);
    // Do not compete with the playing track or accumulate a large speculative queue.
    if (this.pending.size >= 2) return Promise.resolve(null);
    const promise = this.fetcher(`/api/audio/${id}?preload=1`, { signal: AbortSignal.timeout(90000) })
      .then(async response => {
        if (!response.ok) throw new Error('Preload unavailable');
        const blob = await response.blob();
        if (!blob.size || blob.size > Math.min(this.maxBytes, 32 * 1024 ** 2)) return null;
        const entry = { url: this.urls.createObjectURL(blob), size: blob.size };
        this.entries.set(id, entry); this.trim();
        return this.entries.has(id) ? entry.url : null;
      }).catch(() => null).finally(() => this.pending.delete(id));
    this.pending.set(id, promise);
    return promise;
  }
  dispose() {
    for (const entry of this.entries.values()) this.urls.revokeObjectURL(entry.url);
    this.entries.clear();
  }
}
