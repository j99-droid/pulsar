const normalize = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function lyricMetadata(info, fallback = {}) {
  const artist = String(info?.artist || info?.artists?.join(', ') || fallback.artist || info?.channel || '').replace(/\s*-\s*Topic$/i, '').trim();
  let title = String(info?.track || fallback.title || info?.title || '').trim();
  if (title.toLowerCase().startsWith(artist.toLowerCase() + ' - ')) title = title.slice(artist.length + 3);
  title = title.replace(/\s*[([](?:official\s*(?:audio|music\s*video|video)|audio|lyrics?|visuali[sz]er)[^\])]*[\])]/gi, '').trim();
  return { title, artist, album: info?.album || fallback.album || '', duration: Number(info?.duration || fallback.duration || 0) };
}

export function matchesLyrics(record, track) {
  return !!record && normalize(record.trackName) === normalize(track.title) &&
    normalize(record.artistName) === normalize(track.artist) &&
    Number.isFinite(Number(record.duration)) && Math.abs(Number(record.duration) - track.duration) <= 2;
}

export class LyricsProvider {
  constructor(fetcher = (...args) => fetch(...args)) {
    this.fetcher = fetcher; this.cache = new Map(); this.queue = Promise.resolve(); this.nextRequest = 0;
  }
  lookup(track) {
    if (!track.title || !track.artist || track.duration < 1 || track.duration > 3600) return Promise.resolve(null);
    const key = JSON.stringify(track);
    const hit = this.cache.get(key);
    if (hit && Date.now() < hit.expires) return hit.promise;
    const promise = this.queue.then(async () => {
      if (this.nextRequest > Date.now() + 1000) return null;
      const wait = this.nextRequest - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      const url = new URL('https://lrclib.net/api/get');
      url.search = new URLSearchParams({ track_name: track.title, artist_name: track.artist, duration: Math.round(track.duration), ...(track.album ? { album_name: track.album } : {}) }).toString();
      try {
        const response = await this.fetcher(url, { headers: { 'User-Agent': 'YTClient/1.0 (local desktop music player; http://127.0.0.1:7778)' }, signal: AbortSignal.timeout(10000) });
        if (response.status === 429 || response.status === 503) {
          const retry = response.headers.get('retry-after');
          const delay = /^\d+$/.test(retry || '') ? Number(retry) * 1000 : Math.max(1000, Date.parse(retry || '') - Date.now());
          this.nextRequest = Date.now() + (Number.isFinite(delay) ? Math.max(1000, delay) : 60000) * 1.2;
          return null;
        }
        this.nextRequest = Date.now() + 300;
        if (!response.ok) return null;
        const record = await response.json();
        return matchesLyrics(record, track) ? record : null;
      } catch { this.nextRequest = Date.now() + 1000; return null; }
    });
    this.queue = promise.catch(() => null);
    this.cache.set(key, { promise, expires: Date.now() + 3600e3 });
    if (this.cache.size > 100) this.cache.delete(this.cache.keys().next().value);
    return promise;
  }
}
