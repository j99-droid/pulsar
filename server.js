// Pulsar — a local YouTube client that signs in with your own account's cookies.
// Browsing/account actions go through InnerTube (youtubei.js); stream resolution and
// downloads go through yt-dlp, which handles signature/n-challenge solving.
import express from 'express';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Innertube, UniversalCache } from 'youtubei.js';
import { collect, normalize, find, txt, bestThumb, comment } from './lib/normalize.js';
import * as M from './lib/music.js';
import { hasSessionCookie, youtubeCookieHeader } from './lib/auth.js';
import { openSignInWindow, readSignInCookies, closeSignInWindow } from './lib/signin.js';
import { ensureYtdlp, ensureFfmpeg, ytdlpFile, unpacked } from './lib/binaries.js';
import ffmpegPath from 'ffmpeg-static';
import ffprobe from 'ffprobe-static';
import { AudioCache } from './lib/audio-cache.js';
import { LyricsProvider, lyricMetadata } from './lib/lyrics.js';
import { applyChip } from './lib/home-feed.js';
import { YtdlpUpdater } from './lib/ytdlp-updater.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Desktop app: the Electron shell points this at the per-user data folder. Headless runs keep ./data.
const DATA = process.env.YT_CLIENT_DATA || path.join(ROOT, 'data');
const DOWNLOADS = path.join(DATA, 'downloads');
const COOKIES = path.join(DATA, 'cookies.txt');
const SETTINGS = path.join(DATA, 'settings.json');
const BIN = path.join(DATA, 'bin'); // yt-dlp (downloaded, then self-updating) and ffmpeg + ffprobe (copied from the app)
const YTDLP = process.env.YTDLP || ytdlpFile(BIN);
const PORT = Number(process.env.PORT || 7777);
const HOST = process.env.HOST || '127.0.0.1';
// Release tag (e.g. v26.1), or tag-commits-hash[-dirty] in a development checkout.
const VERSION = (() => {
  try { return execFileSync('git', ['describe', '--tags', '--always', '--dirty'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return 'v' + JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; }
})();
fs.mkdirSync(DOWNLOADS, { recursive: true });
if (!process.env.YTDLP) await ensureYtdlp(BIN).catch((e) => console.error(e.message));
const FFMPEG_DIR = process.env.FFMPEG_DIR || ensureFfmpeg(BIN, [unpacked(ffmpegPath), unpacked(ffprobe.path)]);

// ---------- settings ----------
const defaultSettings = { region: 'US', language: 'en', defaultQuality: 1080, preferCodec: 'auto', autoplay: true, sponsorblock: ['sponsor', 'selfpromo', 'interaction'], downloadQuality: 'best', autoUpdateEngine: true };
let settings = { ...defaultSettings, ...(fs.existsSync(SETTINGS) ? JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) : {}) };
const saveSettings = () => fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2));

// ---------- auth / innertube ----------
function readCookieHeader() {
  if (!fs.existsSync(COOKIES)) return '';
  return youtubeCookieHeader(fs.readFileSync(COOKIES, 'utf8'));
}

let yt = null;
let ytPromise = null;
async function getYT() {
  if (yt) return yt;
  if (!ytPromise) {
    const cookie = readCookieHeader();
    ytPromise = Innertube.create({
      cookie: hasSessionCookie(cookie) ? cookie : undefined,
      retrieve_player: false,
      lang: settings.language,
      location: settings.region,
      cache: new UniversalCache(true, path.join(DATA, 'cache')),
    }).then((i) => (yt = i)).finally(() => (ytPromise = null));
  }
  return ytPromise;
}
function resetYT() { yt = null; infoCache.clear(); }

// ---------- yt-dlp ----------
function ytdlpArgs(extra) {
  const args = ['--no-warnings', '--js-runtimes', `node:${process.execPath}`, '--ffmpeg-location', FFMPEG_DIR];
  if (fs.existsSync(COOKIES)) args.push('--cookies', COOKIES);
  return [...args, ...extra];
}
function runYtdlp(extra, { onLine, signal } = {}) {
  return new Promise((resolve, reject) => {
    // Inside Electron, process.execPath is the Electron binary; this makes it behave as plain Node for yt-dlp's JS challenge solver.
    const p = spawn(YTDLP, ytdlpArgs(extra), { signal, env: process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env });
    let out = '', err = '';
    p.stdout.on('data', (d) => {
      out += d;
      if (onLine) { const lines = out.split('\n'); out = lines.pop(); lines.forEach(onLine); }
    });
    let errBuf = '';
    p.stderr.on('data', (d) => {
      err += d;
      if (onLine) { errBuf += d; const lines = errBuf.split('\n'); errBuf = lines.pop(); lines.forEach(onLine); }
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `yt-dlp exited ${code}`))));
  });
}

// ---------- caches ----------
const infoCache = new Map(); // videoId -> { at, data }
const INFO_TTL = 2 * 3600e3;
const ytdlpUpdater = new YtdlpUpdater({ binary: YTDLP, enabled: () => settings.autoUpdateEngine !== false, onUpdated: (v) => { infoCache.clear(); console.log(`yt-dlp updated to ${v}`); } });
ytdlpUpdater.start();
async function ytdlpInfo(id, retry = true) {
  const hit = infoCache.get(id);
  if (hit && Date.now() - hit.at < INFO_TTL) return hit.data;
  const p = runYtdlp(['-J', '--no-playlist', `https://www.youtube.com/watch?v=${id}`]).then((s) => JSON.parse(s));
  infoCache.set(id, { at: Date.now(), data: p });
  try { const d = await p; infoCache.set(id, { at: Date.now(), data: d }); return d; }
  catch (e) {
    infoCache.delete(id);
    // A YouTube player change can break every track at once; a newer yt-dlp usually fixes it.
    if (retry && await ytdlpUpdater.recover(e)) return ytdlpInfo(id, false);
    throw e;
  }
}

const conts = new Map(); // token -> { obj, at, map }
function stash(obj, map) {
  if (!obj?.has_continuation) return null;
  const token = crypto.randomBytes(9).toString('base64url');
  conts.set(token, { obj, at: Date.now(), map });
  return token;
}
setInterval(() => {
  const cutoff = Date.now() - 3600e3;
  for (const [k, v] of conts) if (v.at < cutoff) conts.delete(k);
}, 600e3).unref();

const pageOf = (obj) => ({ items: collect(obj.page ?? obj), next: stash(obj, 'items') });

// ---------- app ----------
const app = express();
app.get('/api/health', (req, res) => res.json({ app: 'yt-client', version: VERSION }));
app.use(express.json({ limit: '5mb' }));
app.use(express.text({ limit: '5mb', type: 'text/plain' }));
app.use('/vendor/hls', express.static(path.join(ROOT, 'node_modules/hls.js/dist')));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/files', express.static(DOWNLOADS));

const h = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(req.method, req.url, e);
  if (!res.headersSent) res.status(500).json({ error: e.message || String(e) });
});

// ---- auth
app.use('/api/auth', (req, res, next) => {
  const origin = req.get('origin');
  if (origin && origin !== `${req.protocol}://${req.get('host')}`) return res.status(403).json({ error: 'Open sign-in from Pulsar.' });
  next();
});

let signInAttempt = null;
app.post('/api/auth/window', h(async (req, res) => {
  await openSignInWindow(DATA);
  signInAttempt = { expires: Date.now() + 30 * 60e3 };
  res.json({ opened: true });
}));

async function connectCookies(text) {
  const cookie = youtubeCookieHeader(text);
  if (!hasSessionCookie(cookie)) throw new Error('No YouTube sign-in session was found. Finish signing in in the browser window, then click Connect account.');
  const candidate = await Innertube.create({ cookie, retrieve_player: false, lang: settings.language, location: settings.region });
  const accounts = await candidate.account.getInfo(true);
  if (!accounts.length) throw new Error('YouTube did not accept this session. Sign in again and retry.');
  keepYoutubeCookies(text);
  resetYT();
  yt = candidate;
  return { signedIn: true };
}

let connecting = false;
app.post('/api/auth/window/complete', h(async (req, res) => {
  if (!signInAttempt || signInAttempt.expires < Date.now()) return res.status(409).json({ error: 'Open the sign-in window again to connect your account.' });
  if (connecting) return res.status(409).json({ error: 'Your account is already being connected.' });
  const attempt = signInAttempt;
  connecting = true;
  try {
    res.json(await connectCookies(await readSignInCookies(DATA)));
    if (signInAttempt === attempt) signInAttempt = null;
    closeSignInWindow(DATA);
  } finally { connecting = false; }
}));

app.get('/api/me', h(async (req, res) => {
  const i = await getYT();
  if (!i.session.logged_in) {
    const hasCookies = fs.existsSync(COOKIES);
    return res.json({ signedIn: false, hasCookies, ...(hasCookies ? { error: 'The imported cookies do not contain a YouTube sign-in session. Import from the browser where you are signed in.' } : {}) });
  }
  let acc = {};
  try {
    const accounts = await i.account.getInfo(true);
    const a = accounts.find(a => a.is_selected) || accounts[0];
    if (!a) return res.json({ signedIn: false, hasCookies: fs.existsSync(COOKIES), error: 'YouTube did not accept this session. Import cookies from the browser where you are signed in.' });
    acc = { name: txt(a?.account_name), photo: bestThumb(a?.account_photo), handle: txt(a?.channel_handle) };
  } catch (e) { return res.json({ signedIn: false, hasCookies: fs.existsSync(COOKIES), error: e.message }); }
  res.json({ signedIn: true, ...acc });
}));

function keepYoutubeCookies(text) {
  const lines = text.split(/\r?\n/).filter((l) => {
    const d = l.replace(/^#HttpOnly_/, '').split('\t')[0];
    return /(^|\.)(youtube|google)\.com$/.test(d);
  });
  fs.writeFileSync(COOKIES, '# Netscape HTTP Cookie File\n' + lines.join('\n') + '\n', { mode: 0o600 });
}

app.post('/api/auth/cookies', h(async (req, res) => {
  const text = typeof req.body === 'string' ? req.body : req.body?.text;
  if (!text || !/\t/.test(text)) return res.status(400).json({ error: 'Paste a Netscape-format cookies.txt' });
  res.json(await connectCookies(text));
}));

app.post('/api/auth/logout', h(async (req, res) => {
  fs.rmSync(COOKIES, { force: true });
  resetYT();
  res.json({ ok: true });
}));

app.get('/api/settings', (req, res) => res.json(settings));
app.post('/api/settings', h(async (req, res) => {
  const relocale = req.body.region !== settings.region || req.body.language !== settings.language;
  settings = { ...settings, ...req.body };
  saveSettings();
  if (relocale) resetYT();
  res.json(settings);
}));

// ---- feeds
const feeds = {
  home: (i) => i.getHomeFeed(),
  subscriptions: (i) => i.getSubscriptionsFeed(),
  history: (i) => i.getHistory(),
  channels: (i) => i.getChannelsFeed(),
  playlists: (i) => i.getPlaylists(),
};
app.get('/api/feed/:name', h(async (req, res) => {
  const f = feeds[req.params.name];
  if (!f) return res.status(404).json({ error: 'Unknown feed' });
  const i = await getYT();
  const feed = await f(i);
  if (req.params.name !== 'home') return res.json(pageOf(feed));
  const chosen = await applyChip(feed, String(req.query.chip || ''), { usable: (f) => collect(f.page ?? f).length > 0 });
  const out = pageOf(chosen.feed);
  out.chips = (feed.filters || []).map(String).filter(Boolean);
  out.selected = chosen.selected;
  if (chosen.error) out.filterError = 'That topic could not be loaded, so you are seeing your main feed.';
  res.json(out);
}));

app.get('/api/more/:token', h(async (req, res) => {
  const c = conts.get(req.params.token);
  if (!c) return res.status(410).json({ error: 'Expired — reload the page' });
  conts.delete(req.params.token);
  const next = await c.obj.getContinuation();
  if (c.map === 'comments') return res.json(commentsPage(next));
  if (c.map === 'replies') return res.json(repliesPage(next));
  if (typeof c.map === 'function') return res.json(c.map(next));
  res.json(pageOf(next));
}));

// ---- search
app.get('/api/search', h(async (req, res) => {
  const i = await getYT();
  const { q, type, upload_date, duration, prioritize, features } = req.query;
  const filters = {};
  if (type && type !== 'all') filters.type = type;
  if (upload_date && upload_date !== 'all') filters.upload_date = upload_date;
  if (duration && duration !== 'all') filters.duration = duration;
  if (prioritize) filters.prioritize = prioritize;
  if (features) filters.features = String(features).split(',').filter(Boolean);
  const s = await i.search(String(q || ''), filters);
  res.json({ ...pageOf(s), refinements: s.refinements || [], corrected: txt(s.page?.contents ? find(s.page.contents, (o) => o.type === 'ShowingResultsFor')?.corrected_query : '') });
}));

app.get('/api/suggest', h(async (req, res) => {
  const i = await getYT();
  res.json(await i.getSearchSuggestions(String(req.query.q || '')));
}));

// ---- watch
app.get('/api/video/:id', h(async (req, res) => {
  const id = req.params.id;
  const i = await getYT();
  const [dl, info] = await Promise.allSettled([ytdlpInfo(id), i.getInfo(id)]);
  if (dl.status === 'rejected' && info.status === 'rejected') throw dl.reason;
  const d = dl.status === 'fulfilled' ? dl.value : null;
  const v = info.status === 'fulfilled' ? info.value : null;

  const formats = { video: [], audio: [], muxed: [] };
  for (const f of d?.formats || []) {
    if (f.has_drm || /-drc$/.test(f.format_id)) continue;
    const base = { id: f.format_id, ext: f.ext, note: f.format_note || '', tbr: f.tbr || 0, size: f.filesize || f.filesize_approx || 0, proto: f.protocol };
    const hasV = f.vcodec && f.vcodec !== 'none';
    const hasA = f.acodec && f.acodec !== 'none';
    if (f.protocol !== 'https') {
      if (hasV) formats.muxed.push({ ...base, height: f.height, hls: true });
      continue;
    }
    if (hasV && !hasA) formats.video.push({ ...base, height: f.height, width: f.width, fps: f.fps, vcodec: f.vcodec, hdr: f.dynamic_range && f.dynamic_range !== 'SDR' });
    else if (hasA && !hasV) formats.audio.push({ ...base, acodec: f.acodec, abr: f.abr || 0, lang: f.language || '', langPref: f.language_preference ?? -1 });
    else if (hasV && hasA) formats.muxed.push({ ...base, height: f.height, vcodec: f.vcodec, acodec: f.acodec });
  }

  const subs = [];
  for (const [lang, list] of Object.entries(d?.subtitles || {})) if (lang !== 'live_chat' && list.some((s) => s.ext === 'vtt')) subs.push({ lang, name: list[0].name || lang, auto: false });
  for (const [lang, list] of Object.entries(d?.automatic_captions || {})) {
    if (!/-orig$/.test(lang) && lang !== 'en') continue;
    if (list.some((s) => s.ext === 'vtt')) subs.push({ lang, name: (list[0].name || lang) + ' (auto)', auto: true });
  }

  let likeStatus = 'INDIFFERENT', subscribed = false, subs_count = '', channelThumb = '', related = [], nextId = null, likesText = '';
  if (v) {
    const lb = find(v.primary_info, (o) => o.type === 'LikeButtonView');
    likeStatus = lb?.like_status_entity?.like_status || 'INDIFFERENT';
    likesText = lb?.toggle_button?.default_button?.title || '';
    const sb = v.secondary_info?.subscribe_button;
    subscribed = !!(sb?.subscribed ?? find(sb, (o) => typeof o.subscribed === 'boolean')?.subscribed);
    subs_count = txt(v.secondary_info?.owner?.subscriber_count);
    channelThumb = bestThumb(v.secondary_info?.owner?.author?.thumbnails);
    related = collect(v.watch_next_feed);
    nextId = v.autoplay_video_endpoint?.payload?.videoId || related.find((r) => r.kind === 'video')?.id || null;
  }
  const b = v?.basic_info || {};

  res.json({
    id,
    title: d?.title || b.title || '',
    description: d?.description ?? txt(v?.secondary_info?.description) ?? '',
    channel: d?.channel || b.author || '',
    channelId: d?.channel_id || b.channel_id || '',
    channelThumb,
    channelVerified: !!d?.channel_is_verified,
    subscribers: subs_count || (d?.channel_follower_count ? `${fmtNum(d.channel_follower_count)} subscribers` : ''),
    subscribed,
    views: d?.view_count ?? b.view_count ?? 0,
    likes: d?.like_count ?? b.like_count ?? 0,
    likesText,
    likeStatus,
    published: txt(v?.primary_info?.relative_date) || txt(v?.primary_info?.published) || d?.upload_date || '',
    uploadDate: d?.upload_date || '',
    duration: d?.duration || b.duration || 0,
    isLive: !!(d?.is_live || b.is_live),
    liveStatus: d?.live_status || '',
    availability: d?.availability || '',
    thumbnail: d?.thumbnail || bestThumb(b.thumbnail),
    chapters: (d?.chapters || []).map((c) => ({ start: c.start_time, end: c.end_time, title: c.title })),
    heatmap: (d?.heatmap || []).map((x) => [x.start_time, x.value]),
    tags: d?.tags || [],
    category: d?.categories?.[0] || '',
    formats,
    hls: d?.is_live ? (d.formats || []).find((f) => f.manifest_url)?.manifest_url && `/api/hls?u=${encodeURIComponent(d.formats.find((f) => f.manifest_url).manifest_url)}` : null,
    subtitles: subs,
    related,
    nextId,
    commentCount: d?.comment_count || 0,
    error: dl.status === 'rejected' ? dl.reason.message : undefined,
  });
}));

function fmtNum(n) { return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n); }

// Streams googlevideo through this server with Range support. Upstream ranges are
// capped at 10 MB because googlevideo throttles large single requests.
const CHUNK = 10 * 1024 * 1024;
app.get('/api/stream/:id/:fmt', h(async (req, res) => {
  const d = await ytdlpInfo(req.params.id);
  const f = d.formats.find((x) => x.format_id === req.params.fmt);
  if (!f) return res.status(404).end();
  // Fresh googlevideo URLs 403 until their available_at time has passed.
  const wait = (f.available_at || 0) * 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait + 250, 15000)));
  await pipeRange(req, res, f.url, f.http_headers, f.filesize);
}));

async function pipeRange(req, res, url, headers = {}, knownSize) {
  let start = 0, end = null;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) { start = m[1] ? Number(m[1]) : 0; end = m[2] ? Number(m[2]) : null; }
  const wantRange = !!m;
  const capEnd = wantRange ? Math.min(end ?? Infinity, start + CHUNK - 1) : null;
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const upstream = await fetch(url, {
    headers: { ...headers, ...(wantRange ? { Range: `bytes=${start}-${capEnd === Infinity ? '' : capEnd}` } : {}) },
    signal: ac.signal,
  });
  if (!upstream.ok && upstream.status !== 206) {
    infoCache.delete(req.params.id);
    return res.status(upstream.status).end();
  }
  res.status(upstream.status);
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified']) {
    const val = upstream.headers.get(k);
    if (val) res.setHeader(k, val);
  }
  if (!upstream.headers.get('accept-ranges')) res.setHeader('accept-ranges', 'bytes');
  res.setHeader('cache-control', 'private, max-age=3600');
  if (!upstream.body) return res.end();
  Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
}

// HLS proxy for live streams — rewrites playlist entries to come back through here.
const HLS_HOSTS = /(^|\.)(googlevideo\.com|youtube\.com)$/;
app.get('/api/hls', h(async (req, res) => {
  const u = new URL(String(req.query.u));
  if (!HLS_HOSTS.test(u.hostname)) return res.status(400).end();
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const r = await fetch(u, { signal: ac.signal });
  const ct = r.headers.get('content-type') || '';
  if (/mpegurl/i.test(ct) || u.hostname === 'manifest.googlevideo.com' || u.pathname.endsWith('.m3u8')) {
    const body = await r.text();
    const rew = (s) => `/api/hls?u=${encodeURIComponent(new URL(s, u).toString())}`;
    const out = body.split('\n').map((l) => (l && !l.startsWith('#') ? rew(l.trim()) : l.replace(/URI="([^"]+)"/g, (_, s) => `URI="${rew(s)}"`))).join('\n');
    res.type('application/vnd.apple.mpegurl').send(out);
  } else {
    res.status(r.status);
    if (ct) res.setHeader('content-type', ct);
    Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
  }
}));

app.get('/api/captions/:id/:lang', h(async (req, res) => {
  const d = await ytdlpInfo(req.params.id);
  const pool = req.query.auto ? d.automatic_captions : d.subtitles;
  const s = (pool?.[req.params.lang] || []).find((x) => x.ext === 'vtt');
  if (!s) return res.status(404).end();
  const r = await fetch(s.url);
  res.type('text/vtt').send(await r.text());
}));

app.get('/api/storyboard/:id', h(async (req, res) => {
  const d = await ytdlpInfo(req.params.id);
  const sb = (d.formats || []).filter((f) => f.format_id?.startsWith('sb')).sort((a, b) => (b.width || 0) - (a.width || 0))[0];
  if (!sb) return res.json(null);
  res.json({ width: sb.width, height: sb.height, rows: sb.rows, columns: sb.columns, fps: sb.fps, fragments: sb.fragments.map((f) => ({ url: `/api/img?u=${encodeURIComponent(f.url)}`, duration: f.duration })) });
}));

app.get('/api/img', h(async (req, res) => {
  const u = new URL(String(req.query.u));
  if (!/(^|\.)(ytimg\.com|ggpht\.com|googleusercontent\.com)$/.test(u.hostname)) return res.status(400).end();
  const r = await fetch(u);
  res.setHeader('content-type', r.headers.get('content-type') || 'image/jpeg');
  res.setHeader('cache-control', 'public, max-age=86400');
  Readable.fromWeb(r.body).pipe(res);
}));

app.post('/api/watched/:id', h(async (req, res) => {
  const i = await getYT();
  if (!i.session.logged_in) return res.json({ ok: false });
  const info = await i.getInfo(req.params.id);
  await info.addToWatchHistory();
  res.json({ ok: true });
}));

// ---- comments
function commentsPage(c) {
  const threads = (c.contents || []).filter((t) => t.comment);
  for (const t of threads) threadCache.set(t.comment.comment_id, t);
  return {
    items: threads.map(comment),
    count: txt(c.header?.count) || txt(c.header?.comments_count) || '',
    next: stash(c, 'comments'),
  };
}
function repliesPage(t) {
  return { items: (t.replies || []).map(comment), next: stash(t, 'replies') };
}
const threadCache = new Map();
app.get('/api/comments/:id', h(async (req, res) => {
  const i = await getYT();
  const c = await i.getComments(req.params.id, req.query.sort === 'new' ? 'NEWEST_FIRST' : 'TOP_COMMENTS');
  res.json(commentsPage(c));
}));
app.get('/api/replies/:commentId', h(async (req, res) => {
  const t = threadCache.get(req.params.commentId);
  if (!t) return res.status(410).json({ error: 'Reload comments' });
  const full = await t.getReplies();
  res.json(repliesPage(full));
}));
app.post('/api/comment/:id', h(async (req, res) => {
  const i = await getYT();
  await i.interact.comment(req.params.id, String(req.body.text || ''));
  res.json({ ok: true });
}));

// ---- interactions
app.post('/api/rate/:id', h(async (req, res) => {
  const i = await getYT();
  const r = req.body.rating;
  if (r === 'like') await i.interact.like(req.params.id);
  else if (r === 'dislike') await i.interact.dislike(req.params.id);
  else await i.interact.removeRating(req.params.id);
  res.json({ ok: true });
}));
app.post('/api/subscribe/:channelId', h(async (req, res) => {
  const i = await getYT();
  if (req.body.subscribe) await i.interact.subscribe(req.params.channelId);
  else await i.interact.unsubscribe(req.params.channelId);
  if (req.body.notifications) await i.interact.setNotificationPreferences(req.params.channelId, req.body.notifications);
  res.json({ ok: true });
}));

// ---- channels
async function resolveChannel(i, id) {
  if (id.startsWith('UC')) return id;
  const ep = await i.resolveURL(`https://www.youtube.com/${id.startsWith('@') ? id : '@' + id}`);
  return ep?.payload?.browseId || id;
}
app.get('/api/channel/:id', h(async (req, res) => {
  const i = await getYT();
  const cid = await resolveChannel(i, req.params.id);
  const ch = await i.getChannel(cid);
  const tab = req.query.tab || 'videos';
  let list = ch;
  if (req.query.q) list = await ch.search(String(req.query.q));
  else if (tab === 'videos' && ch.has_videos) list = await ch.getVideos();
  else if (tab === 'shorts' && ch.has_shorts) list = await ch.getShorts();
  else if (tab === 'live' && ch.has_live_streams) list = await ch.getLiveStreams();
  else if (tab === 'playlists' && ch.has_playlists) list = await ch.getPlaylists();
  else if (tab === 'podcasts' && ch.has_podcasts) list = await ch.getPodcasts();
  if (req.query.sort && list.applySort) { try { list = await list.applySort(req.query.sort); } catch {} }
  const md = ch.metadata || {};
  const header = ch.header;
  const banner = bestThumb(find(header, (o) => o.type === 'ImageBannerView')?.image) || bestThumb(header?.banner);
  const rows = [];
  find(header, (o) => { if (o.type === 'ContentMetadataView') { for (const r of o.metadata_rows || []) rows.push((r.metadata_parts || []).map((p) => txt(p.text)).filter(Boolean).join(' • ')); return true; } return false; });
  const subBtn = find(header, (o) => typeof o.subscribed === 'boolean' || typeof o.is_subscribed === 'boolean');
  res.json({
    id: cid,
    title: md.title || '',
    description: md.description || '',
    avatar: bestThumb(md.avatar || md.thumbnail),
    banner,
    meta: rows.filter(Boolean),
    subscribed: !!(subBtn?.subscribed ?? subBtn?.is_subscribed),
    tabs: { videos: ch.has_videos, shorts: ch.has_shorts, live: ch.has_live_streams, playlists: ch.has_playlists, podcasts: ch.has_podcasts },
    sorts: list.sort_filters || [],
    ...pageOf(list),
  });
}));

// ---- playlists
app.get('/api/playlist/:id', h(async (req, res) => {
  const i = await getYT();
  const pl = await i.getPlaylist(req.params.id);
  const info = pl.info || {};
  res.json({
    id: req.params.id,
    title: info.title || '',
    description: info.description || '',
    author: info.author?.name || '',
    authorId: info.author?.id || '',
    total: info.total_items || '',
    views: info.views || '',
    updated: info.last_updated || '',
    privacy: info.privacy || '',
    thumb: bestThumb(info.thumbnails),
    editable: !!pl.page?.sidebar && !!find(pl.page?.header ?? pl.page?.sidebar, (o) => o.type === 'PlaylistEditEndpoint' || o.name === 'playlistEditEndpoint'),
    items: collect(pl.items ?? pl.videos),
    next: stash(pl, 'items'),
  });
}));
app.post('/api/playlist', h(async (req, res) => {
  const i = await getYT();
  const r = await i.playlist.create(String(req.body.title), req.body.videoIds || [], req.body.privacy || 'PRIVATE');
  res.json(r);
}));
app.post('/api/playlist/:id/add', h(async (req, res) => {
  const i = await getYT();
  res.json(await i.playlist.addVideos(req.params.id, [req.body.videoId]));
}));
app.post('/api/playlist/:id/remove', h(async (req, res) => {
  const i = await getYT();
  res.json(await i.playlist.removeVideos(req.params.id, [req.body.videoId]));
}));
app.delete('/api/playlist/:id', h(async (req, res) => {
  const i = await getYT();
  res.json(await i.playlist.delete(req.params.id));
}));

app.get('/api/notifications', h(async (req, res) => {
  const i = await getYT();
  const n = await i.getNotifications();
  const items = (n.contents || []).filter((x) => x.type === 'Notification').map((x) => ({
    id: x.video_id || x.notification_id,
    videoId: x.video_id || x.endpoint?.payload?.videoId,
    text: txt(x.short_message),
    when: txt(x.sent_time),
    thumb: bestThumb(x.video_thumbnails),
    avatar: bestThumb(x.thumbnails),
    read: x.read,
  }));
  res.json({ items });
}));

app.get('/api/sponsorblock/:id', h(async (req, res) => {
  const cats = encodeURIComponent(JSON.stringify(settings.sponsorblock?.length ? settings.sponsorblock : ['sponsor']));
  const r = await fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${req.params.id}&categories=${cats}`);
  res.json(r.ok ? (await r.json()).map((s) => ({ start: s.segment[0], end: s.segment[1], category: s.category })) : []);
}));

app.get('/api/dislikes/:id', h(async (req, res) => {
  const r = await fetch(`https://returnyoutubedislikeapi.com/votes?videoId=${req.params.id}`);
  res.json(r.ok ? await r.json() : {});
}));

// ---------- downloads ----------
const DL_INDEX = path.join(DATA, 'downloads.json');
let downloads = fs.existsSync(DL_INDEX) ? JSON.parse(fs.readFileSync(DL_INDEX, 'utf8')) : [];
for (const d of downloads) if (d.status === 'downloading' || d.status === 'queued') d.status = 'failed';
const saveDownloads = () => fs.writeFileSync(DL_INDEX, JSON.stringify(downloads.map(({ proc, ...d }) => d), null, 2));
const procs = new Map();

app.get('/api/downloads', (req, res) => res.json(downloads.map(({ proc, ...d }) => d)));
app.post('/api/downloads', h(async (req, res) => {
  const { id, kind = 'video', quality = settings.downloadQuality, title = '', thumb = '', channel = '' } = req.body;
  if (!/^[\w-]{11}$/.test(id) && !/^[\w-]{13,}$/.test(id)) return res.status(400).json({ error: 'Bad id' });
  const isPlaylist = !/^[\w-]{11}$/.test(id);
  const dl = { key: crypto.randomUUID(), id, kind, quality, title, thumb, channel, status: 'downloading', progress: 0, speed: '', eta: '', files: [], at: Date.now() };
  downloads.unshift(dl);
  const fmt = kind === 'audio' ? ['-f', 'bestaudio', '-x', '--audio-format', req.body.audioFormat || 'm4a', '--embed-thumbnail']
    : ['-f', quality === 'best' ? 'bv*+ba/b' : `bv*[height<=${Number(quality) || 1080}]+ba/b[height<=${Number(quality) || 1080}]`, '--merge-output-format', 'mp4', '--embed-chapters', '--embed-subs', '--sub-langs', 'en.*,-live_chat', '--embed-thumbnail'];
  const url = isPlaylist ? `https://www.youtube.com/playlist?list=${id}` : `https://www.youtube.com/watch?v=${id}`;
  const ac = new AbortController();
  procs.set(dl.key, ac);
  const args = [...fmt, '--embed-metadata', '--newline', '--progress-template', 'download:PROG %(progress._percent_str)s %(progress._speed_str)s %(progress._eta_str)s',
    '--print', 'after_move:FILE %(filepath)s', '--print', 'before_dl:TITLE %(title)s',
    '-o', path.join(DOWNLOADS, '%(channel)s/%(title).150B [%(id)s].%(ext)s'), url];
  runYtdlp(args, {
    signal: ac.signal,
    onLine: (line) => {
      if (line.startsWith('PROG ')) {
        const [, pct, speed, eta] = line.split(/\s+/);
        dl.progress = parseFloat(pct) || dl.progress; dl.speed = speed; dl.eta = eta;
      } else if (line.startsWith('FILE ')) {
        dl.files.push(path.relative(DOWNLOADS, line.slice(5).trim()));
      } else if (line.startsWith('TITLE ') && !dl.title) dl.title = line.slice(6);
    },
  }).then(() => { dl.status = 'done'; dl.progress = 100; })
    .catch((e) => { dl.status = ac.signal.aborted ? 'cancelled' : 'failed'; dl.error = e.message; })
    .finally(() => { procs.delete(dl.key); saveDownloads(); });
  saveDownloads();
  res.json(dl);
}));
app.delete('/api/downloads/:key', h(async (req, res) => {
  const dl = downloads.find((d) => d.key === req.params.key);
  if (!dl) return res.status(404).end();
  procs.get(dl.key)?.abort();
  if (req.query.files) for (const f of dl.files) fs.rmSync(path.join(DOWNLOADS, f), { force: true });
  downloads = downloads.filter((d) => d !== dl);
  saveDownloads();
  res.json({ ok: true });
}));

// ---- YouTube Music
const homePage = (feed) => ({ sections: M.sections(feed.sections), next: stash(feed, homePage) });
app.get('/api/music/home', h(async (req, res) => {
  const i = await getYT();
  let feed = await i.music.getHomeFeed();
  const chips = (feed.filters || []).map(String).filter(Boolean);
  if (req.query.chip) feed = await feed.applyFilter(String(req.query.chip));
  res.json({ chips, ...homePage(feed) });
}));

app.get('/api/music/explore', h(async (req, res) => {
  const i = await getYT();
  const ex = await i.music.getExplore();
  res.json({ sections: M.sections(ex.sections) });
}));

// Mood & genre pages ("Chill", "Workout"…) are plain browse pages of carousels.
app.get('/api/music/mood/:id', h(async (req, res) => {
  const i = await getYT();
  const r = await i.actions.execute('/browse', { browseId: req.params.id, params: String(req.query.params || ''), client: 'YTMUSIC', parse: true });
  const tabs = r.contents_memo?.getType?.('SectionList')?.[0]?.contents || [];
  const grids = r.contents_memo?.getType?.('Grid') || [];
  const secs = [...M.sections(tabs), ...grids.map((g) => ({ title: txt(g.header?.title), items: M.items(g.items || g.contents), layout: 'cards' })).filter((s) => s.items.length)];
  res.json({ title: txt(r.header?.title) || '', sections: secs });
}));

app.get('/api/music/search', h(async (req, res) => {
  const i = await getYT();
  const q = String(req.query.q || '');
  const type = String(req.query.type || 'all');
  if (type !== 'all') {
    const s = await i.music.search(q, { type });
    const shelf = s.contents?.find((c) => c.type === 'MusicShelf');
    const page = (x) => ({ items: M.items((x.contents?.contents) || x.contents || []), next: stash(x, page) });
    const first = { items: M.items(shelf?.contents), next: stash(s, (x) => page(x)) };
    return res.json({ ...first, filters: s.filters });
  }
  const s = await i.music.search(q);
  const contents = s.contents || [];
  const top = M.topResult(contents.find((c) => c.type === 'MusicCardShelf'));
  // YT Music now returns either titled shelves or a flat list of one-item sections; group the flat ones by kind.
  const secs = [];
  const loose = [];
  for (const c of contents) {
    if (c.type === 'MusicShelf') secs.push(M.section(c));
    else if (c.type === 'ItemSection') for (const x of c.contents || []) x.type === 'MusicShelf' ? secs.push(M.section(x)) : loose.push(x);
  }
  const groups = [['song', 'Songs', 'rows'], ['video', 'Videos', 'rows'], ['artist', 'Artists', 'cards'], ['album', 'Albums', 'cards'], ['playlist', 'Playlists', 'cards']];
  const flat = M.items(loose);
  for (const [k, title, layout] of groups) { const list = flat.filter((x) => x.kind === k); if (list.length) secs.push({ title, items: list, layout, type: k }); }
  res.json({ top, sections: secs.filter(Boolean), corrected: txt(s.did_you_mean?.corrected_query) || txt(s.showing_results_for?.corrected_query) || '' });
}));

app.get('/api/music/suggest', h(async (req, res) => {
  const i = await getYT();
  const secs = await i.music.getSearchSuggestions(String(req.query.q || ''));
  const out = [];
  for (const s of secs) for (const c of s.contents || []) {
    if (c.type === 'SearchSuggestion') out.push({ text: txt(c.suggestion) });
    else { const it = M.item(c); if (it) out.push(it); }
  }
  res.json(out.slice(0, 12));
}));

app.get('/api/music/album/:id', h(async (req, res) => {
  const i = await getYT();
  const a = await i.music.getAlbum(req.params.id);
  const head = M.header(a.header);
  const tracks = M.items(a.contents).map((t) => ({ ...t, kind: 'song', subtitle: t.subtitle === 'N/A' || !t.subtitle ? (t.artists.length ? t.artists.map((x) => x.name).join(', ') : head.author) : t.subtitle, thumb: t.thumb || head.thumb, album: t.album || { id: req.params.id, name: head.title }, artists: t.artists.length ? t.artists : head.authorId ? [{ name: head.author, id: head.authorId }] : [] }));
  const playlistId = a.contents?.[0]?.overlay?.content?.endpoint?.payload?.playlistId || find(a.header, (o) => o.payload?.playlistId)?.payload?.playlistId || '';
  res.json({ ...head, playlistId, tracks, sections: M.sections(a.sections) });
}));

app.get('/api/music/artist/:id', h(async (req, res) => {
  const i = await getYT();
  const a = await i.music.getArtist(req.params.id);
  const hd = a.header || {};
  const sub = hd.subscription_button;
  const songsShelf = a.sections?.find((s) => s.type === 'MusicShelf');
  res.json({
    id: req.params.id,
    title: txt(hd.title),
    description: txt(hd.description),
    thumb: M.art(hd.thumbnail?.contents || hd.thumbnail || hd.foreground_thumbnail, 1200),
    subscribers: txt(sub?.subscriber_count_text) || txt(sub?.short_subscriber_count_text) || '',
    subscribed: !!sub?.subscribed,
    channelId: sub?.channel_id || req.params.id,
    radioId: hd.start_radio_button?.endpoint?.payload?.playlistId || '',
    shuffleId: hd.play_button?.endpoint?.payload?.playlistId || '',
    songsPlaylist: songsShelf?.endpoint?.payload?.browseId?.replace(/^VL/, '') || '',
    sections: M.sections(a.sections),
  });
}));

const plPage = (p) => ({ items: M.items(p.items || p.contents), next: stash(p, plPage) });
app.get('/api/music/playlist/:id', h(async (req, res) => {
  const i = await getYT();
  const p = await i.music.getPlaylist(req.params.id);
  const head = M.header(p.header);
  res.json({ ...head, id: req.params.id, ...plPage(p) });
}));

app.get('/api/music/library', h(async (req, res) => {
  const i = await getYT();
  if (!i.session.logged_in) return res.json({ signedIn: false, sections: [] });
  const [lib, liked] = await Promise.allSettled([i.music.getLibrary(), i.music.getPlaylist('LM')]);
  const secs = [];
  if (liked.status === 'fulfilled') secs.push({ title: 'Liked music', items: M.items(liked.value.items).slice(0, 40), layout: 'rows', playlistId: 'LM' });
  if (lib.status === 'fulfilled') {
    for (const c of lib.value.contents || []) {
      const list = M.items(c.items || c.contents);
      if (list.length) secs.push({ title: txt(c.header?.title) || txt(c.title) || 'Playlists', items: list, layout: list[0].kind === 'song' ? 'rows' : 'cards' });
    }
  }
  res.json({ signedIn: true, sections: secs });
}));

// Radio / "Up next" for a song (or the continuation of a playlist when list is given).
app.get('/api/music/upnext{/:id}', h(async (req, res) => {
  const i = await getYT();
  const list = String(req.query.list || '');
  let panel;
  if (list) {
    const r = await i.actions.execute('/next', { ...(req.params.id ? { videoId: req.params.id } : {}), playlistId: list, client: 'YTMUSIC', parse: true });
    panel = r.contents_memo?.getType?.('PlaylistPanel')?.[0];
  } else panel = await i.music.getUpNext(req.params.id, true);
  res.json({ title: txt(panel?.title) || '', playlistId: panel?.playlist_id || list, items: M.items(panel?.contents) });
}));

const lyricsProvider = new LyricsProvider();
app.get('/api/music/lyrics/:id', h(async (req, res) => {
  const id = req.params.id;
  if (!/^[\w-]{11}$/.test(id)) return res.status(400).json({ error: 'Invalid track' });
  const i = await getYT();
  const [plain, info] = await Promise.all([i.music.getLyrics(id).catch(() => null), ytdlpInfo(id).catch(() => null)]);
  const metadata = lyricMetadata(info, {
    title: String(req.query.title || '').slice(0, 200), artist: String(req.query.artist || '').slice(0, 200),
    album: String(req.query.album || '').slice(0, 200), duration: Number(req.query.duration || 0),
  });
  const timed = await lyricsProvider.lookup(metadata);
  res.json({ text: timed?.plainLyrics || txt(plain?.description), source: timed?.syncedLyrics ? 'LRCLIB' : txt(plain?.footer), syncedLyrics: timed?.syncedLyrics || '', metadata });
}));

app.get('/api/music/related/:id', h(async (req, res) => {
  const i = await getYT();
  const r = await i.music.getRelated(req.params.id).catch(() => null);
  res.json({ sections: r?.contents ? M.sections(r.contents) : [] });
}));

// Cache complete audio files; cache keys isolate imported account sessions.
const audioCache = new AudioCache(path.join(DATA, 'audio-cache'));
const audioKey = id => crypto.createHash('sha256').update(readCookieHeader().split('; ').filter(pair => /^(SAPISID|__Secure-[13]PAPISID)=/.test(pair)).join('; ')).digest('hex').slice(0, 12) + '-' + id;
async function resolveAudio(id) {
  const d = await ytdlpInfo(id);
  const list = (d.formats || []).filter((f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none') && f.protocol === 'https' && !f.has_drm && !/-drc$/.test(f.format_id));
  const score = (f) => (f.format_id === '141' ? 1e6 : 0) + (f.language_preference ?? 0) * 1e4 + (f.abr || f.tbr || 0);
  const f = list.sort((a, b) => score(b) - score(a))[0];
  if (!f) throw new Error('No audio stream');
  const wait = (f.available_at || 0) * 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait + 250, 15000)));
  return f;
}
const prepareAudio = (id, key) => audioCache.ensure(key, async () => {
  const f = await resolveAudio(id);
  const response = await fetch(f.url, { headers: f.http_headers, signal: AbortSignal.timeout(60000) });
  if (!response.ok) infoCache.delete(id);
  return response;
});
// Download upcoming songs to the disk cache so skipping to them starts immediately.
app.post('/api/audio/:id/prepare', h(async (req, res) => {
  const id = req.params.id;
  if (!/^[\w-]{11}$/.test(id)) return res.status(400).json({ error: 'Invalid track' });
  const key = audioKey(id);
  if (audioCache.get(key)) return res.json({ ready: true });
  if (audioCache.pending.size >= 2 && !audioCache.pending.has(key)) return res.status(429).json({ error: 'Preload already in progress' });
  await prepareAudio(id, key);
  res.json({ ready: true });
}));
app.get('/api/audio/:id', h(async (req, res) => {
  const id = req.params.id;
  if (!/^[\w-]{11}$/.test(id)) return res.status(400).json({ error: 'Invalid track' });
  const key = audioKey(id);
  let cached = audioCache.get(key);
  if (!cached && req.query.preload === '1') {
    if (audioCache.pending.size >= 2 && !audioCache.pending.has(key)) return res.status(429).json({ error: 'Preload already in progress' });
    cached = await prepareAudio(id, key);
  }
  // Skipped to a song that is still being prepared: finishing that download beats starting a second one.
  if (!cached && audioCache.pending.has(key)) cached = await audioCache.pending.get(key).catch(() => null);
  if (cached) {
    res.setHeader('content-type', cached.type);
    res.setHeader('x-audio-cache', 'hit');
    res.setHeader('cache-control', 'private, max-age=86400');
    // The cache sits under ~/.local in the installed app; send() otherwise rejects dot-folders anywhere in the path.
    return res.sendFile(cached.path, { dotfiles: 'allow' });
  }
  const f = await resolveAudio(id);
  res.setHeader('x-audio-cache', 'miss');
  res.setHeader('x-audio-format', `${f.format_id} ${f.acodec} ${Math.round(f.abr || 0)}k`);
  await pipeRange(req, res, f.url, f.http_headers, f.filesize);
}));

app.get('/api/ytdlp', (req, res) => res.json(ytdlpUpdater.status()));
app.post('/api/ytdlp/update', h(async (req, res) => {
  const origin = req.get('origin');
  if (origin && origin !== `${req.protocol}://${req.get('host')}`) return res.status(403).json({ error: 'Update from Pulsar.' });
  await ytdlpUpdater.check({ install: true }).catch(() => {});
  res.json(ytdlpUpdater.status());
}));

app.get(/^\/(?!api|files|vendor).*/, (req, res) => res.sendFile(path.join(ROOT, 'public/index.html'), { dotfiles: 'allow' }));

let listening;
export const ready = new Promise((resolve, reject) => { listening = { resolve, reject }; });
const server = app.listen(PORT, HOST, (error) => {
  if (error) {
    console.error(`Pulsar could not listen on ${HOST}:${PORT}:`, error.message);
    process.exitCode = 1;
    listening.reject(error);
    return;
  }
  console.log(`Pulsar running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  listening.resolve(server);
});
ready.catch(() => {});
let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (shuttingDown) return;
  shuttingDown = true;
  setTimeout(() => process.exit(1), 7000).unref();
  server.close(() => process.exit(0));
});
