export async function api(url, opts = {}) {
  const init = { ...opts };
  if (opts.body && typeof opts.body !== 'string') {
    init.body = JSON.stringify(opts.body);
    init.headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  }
  const r = await fetch(url, init);
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data?.error || `HTTP ${r.status}`);
  return data;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmtTime(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
}

export function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return String(n);
}

export function fmtDate(yyyymmdd) {
  if (!/^\d{8}$/.test(yyyymmdd || '')) return yyyymmdd || '';
  const d = new Date(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6));
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// localStorage that never throws (private windows, blocked storage).
export const store = {
  get(k, d) { try { const v = localStorage.getItem('yt.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('yt.' + k, JSON.stringify(v)); } catch {} },
};

let toastT;
export function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), ms);
}

// Turns plain text into safe HTML with clickable links, timestamps, hashtags.
export function linkify(text, videoId) {
  return esc(text)
    .replace(/(https?:\/\/[^\s<]+)/g, (u) => {
      const m = u.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/);
      if (m) return `<a href="#/watch?v=${m[1]}">${u}</a>`;
      return `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`;
    })
    .replace(/(^|[\s(])((?:\d{1,2}:)?\d{1,2}:\d{2})(?=[\s),.]|$)/gm, (all, pre, ts) => {
      const secs = ts.split(':').reduce((a, b) => a * 60 + Number(b), 0);
      return `${pre}<a href="#" data-seek="${secs}">${ts}</a>`;
    })
    .replace(/(^|\s)#([\p{L}\p{N}_]+)/gu, (all, pre, tag) => `${pre}<a href="#/search?q=%23${encodeURIComponent(tag)}">#${tag}</a>`);
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
