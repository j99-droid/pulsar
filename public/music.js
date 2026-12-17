// YouTube Music: pages under #/music and an audio player bar that stays at the bottom of every page.
import { api, esc, fmtTime, store, toast } from './util.js';
import { MusicPreloader } from './music-cache.js';
import { MusicVisualizer } from './music-visualizer.js';
import { MusicFader } from './music-fade.js';
import { parseLrc, lyricIndex } from './lyrics.js';

const I = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 4h3.5v16H7zM13.5 4H17v16h-3.5z" fill="currentColor" stroke="none"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M6 5v14" /><path d="M18 5 8 12l10 7z" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M18 5v14"/><path d="M6 5l10 7-10 7z" fill="currentColor"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
  repeat1: '<svg viewBox="0 0 24 24"><path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/><path d="M11 10.5l1.5-1V15" stroke-width="1.6"/></svg>',
  like: '<svg viewBox="0 0 24 24"><path d="M7 11v9H4v-9zM7 11l4-8c1.5 0 2.5 1 2.5 2.5V9h5.5a2 2 0 0 1 2 2.3l-1.3 7A2 2 0 0 1 17.7 20H7"/></svg>',
  dislike: '<svg viewBox="0 0 24 24"><path d="M17 13V4h3v9zM17 13l-4 8c-1.5 0-2.5-1-2.5-2.5V15H5a2 2 0 0 1-2-2.3l1.3-7A2 2 0 0 1 6.3 4H17"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/></svg>',
  radio: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5"/></svg>',
  queue: '<svg viewBox="0 0 24 24"><path d="M3 6h13M3 12h13M3 18h8M17 15l5 3-5 3z"/></svg>',
  dl: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
  album: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/></svg>',
  artist: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  video: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9v6l5-3z" fill="currentColor"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
export const MUSIC_ICONS = I;

// Items rendered on a page are kept here so clicks can find the full object without
// stuffing JSON into attributes.
const reg = new Map();
let regN = 0;
const ref = (x) => { const k = 'r' + (++regN).toString(36); reg.set(k, x); return k; };

const byline = (it) => it.artists?.length
  ? it.artists.map((a) => (a.id ? `<a href="#/music/artist/${esc(a.id)}">${esc(a.name)}</a>` : esc(a.name))).join(', ')
  : esc(it.subtitle || '');
const hrefOf = (it) => ({ album: `#/music/album/${it.id}`, playlist: `#/music/playlist/${it.id}`, artist: `#/music/artist/${it.id}`, mood: `#/music/mood/${it.id}?params=${encodeURIComponent(it.params || '')}&title=${encodeURIComponent(it.title)}` }[it.kind] || '');
const playable = (it) => it.kind === 'song' || it.kind === 'video';

// Listening preferences (Settings → Music). Read live, so changes apply to the song already playing.
export const MUSIC_PREFS = { fadeIn: 1, fadeOut: 3, fadePause: true, ahead: 3 };
const pref = (k) => store.get('m.' + k, MUSIC_PREFS[k]);

export function createMusic(ctx) {
  const $ = (s, r = document) => r.querySelector(s);
  const main = ctx.main;

  // ---------------- player state ----------------
  const audio = new Audio();
  audio.preload = 'auto';
  const preloader = new MusicPreloader();
  const lyricsCache = new Map();
  let preloadTimer, preparing = null;
  let loadVersion = 0;
  let timedLyrics = [], activeLyric = -2, lyricsTrack = null, lyricsReadUntil = 0, lyricsNeedCenter = true;
  const st = {
    queue: store.get('m.queue', []),
    index: store.get('m.index', -1),
    source: store.get('m.source', null), // { title, radio, playlistId }
    shuffle: false,
    repeat: store.get('m.repeat', 'off'), // off | all | one
    volume: store.get('m.volume', 1),
    muted: false,
    liked: new Set(store.get('m.liked', [])),
    disliked: new Set(store.get('m.disliked', [])),
    wantPlay: false,
    loadingMore: false,
    view: 'lyrics', // tab in the now-playing panel
  };
  audio.volume = st.volume;
  const cur = () => st.queue[st.index] || null;
  const persist = () => { store.set('m.queue', st.queue.slice(0, 500)); store.set('m.index', st.index); store.set('m.source', st.source); };

  // ---------------- bar ----------------
  const bar = document.createElement('div');
  bar.className = 'mbar';
  bar.hidden = true;
  bar.innerHTML = `
    <div class="mbar-seek"><div class="mbar-buf"></div><div class="mbar-fill"></div><div class="mbar-knob"></div></div>
    <div class="mbar-l">
      <button class="icon-btn" data-m="prev" title="Previous">${I.prev}</button>
      <button class="icon-btn mbar-play" data-m="toggle" title="Play (space)">${I.play}</button>
      <button class="icon-btn" data-m="next" title="Next">${I.next}</button>
      <span class="mbar-time">0:00 / 0:00</span>
    </div>
    <div class="mbar-c">
      <img class="mbar-art" alt="" data-m="expand">
      <div class="mbar-text"><div class="mbar-title"></div><div class="mbar-sub"></div></div>
      <button class="icon-btn" data-m="dislike" title="Dislike">${I.dislike}</button>
      <button class="icon-btn" data-m="like" title="Like">${I.like}</button>
      <button class="icon-btn" data-m="menu" title="More">${I.dots}</button>
    </div>
    <div class="mbar-r"><div class="mvol"><button class="icon-btn" data-m="mute" title="Mute">${I.vol}</button><input type="range" min="0" max="1" step="0.01" aria-label="Volume"></div>
      <button class="icon-btn" data-m="repeat" title="Repeat">${I.repeat}</button>
      <button class="icon-btn" data-m="shuffle" title="Shuffle queue">${I.shuffle}</button>
      <button class="icon-btn" data-m="expand" title="Now playing">${I.up}</button>
    </div>`;
  document.body.appendChild(bar);

  const now = document.createElement('div');
  now.className = 'mnow';
  now.hidden = true;
  now.setAttribute('role', 'dialog');
  now.setAttribute('aria-modal', 'true');
  now.setAttribute('aria-label', 'Now playing');
  now.innerHTML = `<div class="mnow-backdrop" aria-hidden="true"><img alt=""><i></i><i></i></div>
    <header class="mnow-header"><button class="glass-button" data-m="expand" title="Close player" aria-label="Close music player">${I.down}</button><div><span class="mnow-eyebrow">NOW PLAYING</span><p class="mnow-origin"></p></div><div class="mnow-window-actions"><button class="glass-button" data-m="visualizer" aria-label="Toggle visualizer" aria-pressed="true"><svg viewBox="0 0 24 24"><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/></svg></button><button class="glass-button" data-m="fullscreen" aria-label="Enter fullscreen"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div></header>
    <div class="mnow-stage"><section class="mnow-art"><div class="mnow-cover"><img alt="Album artwork"></div><div class="mnow-meta"><span class="mnow-eyebrow">IN YOUR ROTATION</span><h2></h2><div class="mnow-sub"></div></div><canvas class="mnow-spectrum" aria-label="Live audio spectrum" role="img"></canvas><p class="mnow-cache" role="status"></p></section>
    <section class="mnow-side glass-panel"><div class="mnow-tabs" role="tablist" aria-label="Music panel"><button role="tab" id="m-tab-lyrics" data-tab="lyrics" aria-controls="mnow-panel">Lyrics</button><button role="tab" id="m-tab-next" data-tab="next" aria-controls="mnow-panel">Up next</button></div><div class="mnow-body" id="mnow-panel" role="tabpanel"></div></section></div>
    <footer class="mnow-controls glass-panel"><div class="mnow-timeline"><span class="mnow-elapsed">0:00</span><input type="range" class="mnow-seek" min="0" max="100" step="0.1" value="0" aria-label="Seek music" disabled><span class="mnow-duration">0:00</span></div><div class="mnow-control-row"><div class="mnow-quality"><span class="quality-dot"></span><span>LOCAL AUDIO</span></div><div class="mnow-transport"><button class="glass-button" data-m="shuffle" aria-label="Shuffle queue" aria-pressed="false">${I.shuffle}</button><button class="glass-button" data-m="prev" aria-label="Previous song">${I.prev}</button><button class="mnow-play" data-m="toggle" aria-label="Play music">${I.play}</button><button class="glass-button" data-m="next" aria-label="Next song">${I.next}</button><button class="glass-button" data-m="repeat" aria-label="Repeat off">${I.repeat}</button></div><div class="mnow-volume"><button class="glass-button" data-m="mute" aria-label="Mute music">${I.vol}</button><input type="range" min="0" max="1" step="0.01" aria-label="Music volume"><output>100%</output></div></div></footer>`;
  document.body.appendChild(now);

  const ui = { seek: $('.mbar-seek', bar), fill: $('.mbar-fill', bar), buf: $('.mbar-buf', bar), knob: $('.mbar-knob', bar), time: $('.mbar-time', bar), art: $('.mbar-art', bar), title: $('.mbar-title', bar), sub: $('.mbar-sub', bar), play: $('.mbar-play', bar), vol: $('.mvol input', bar) };
  ui.vol.value = st.volume;
  const visualizer = new MusicVisualizer(audio, $('.mnow-spectrum', now));
  const fader = new MusicFader(() => visualizer.output);
  let fadeInPending = false, fadingOut = false;
  addEventListener('themechange', () => { visualizer.colors = null; visualizer.draw(); });
  for (const b of bar.querySelectorAll('button[title]')) b.setAttribute('aria-label', b.title);
  syncVolume();

  function renderBar() {
    const t = cur();
    bar.hidden = !t;
    document.body.classList.toggle('has-mbar', !!t);
    if (!t) return;
    ui.art.src = t.thumb || '';
    ui.title.textContent = t.title;
    ui.sub.innerHTML = [byline(t), t.album?.name ? (t.album.id ? `<a href="#/music/album/${esc(t.album.id)}">${esc(t.album.name)}</a>` : esc(t.album.name)) : ''].filter(Boolean).join(' • ');
    $('[data-m="like"]', bar).classList.toggle('on', st.liked.has(t.id));
    $('[data-m="dislike"]', bar).classList.toggle('on', st.disliked.has(t.id));
    $('[data-m="shuffle"]', bar).classList.toggle('on', st.shuffle);
    const rp = $('[data-m="repeat"]', bar);
    rp.innerHTML = st.repeat === 'one' ? I.repeat1 : I.repeat;
    rp.classList.toggle('on', st.repeat !== 'off');
    rp.title = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[st.repeat];
    syncPlayState();
    if (!now.hidden) renderNow();
    if (st.wantPlay) schedulePreload();
    highlightRows();
  }

  function syncPlayState() {
    const playing = st.wantPlay;
    ui.play.innerHTML = playing ? I.pause : I.play;
    bar.classList.toggle('playing', playing);
    ui.play.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
    const button = $('[data-m="toggle"]', now);
    button.innerHTML = playing ? I.pause : I.play;
    button.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
    now.classList.toggle('is-playing', playing);
    visualizer.update({ open: !now.hidden, playing: playing && !audio.paused });
    document.body.classList.toggle('music-playing', playing);
    if (navigator.mediaSession && ctx.musicOwnsSession()) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }

  function tick() {
    const d = audio.duration || cur()?.seconds || 0;
    const t = audio.currentTime || 0;
    const pct = d ? (t / d) * 100 : 0;
    ui.fill.style.width = pct + '%';
    ui.knob.style.left = pct + '%';
    try { if (audio.buffered.length) ui.buf.style.width = (audio.buffered.end(audio.buffered.length - 1) / d) * 100 + '%'; } catch {}
    ui.time.textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
    if (d && t > 1 && Math.floor(t) % 5 === 0) store.set('m.pos', { id: cur()?.id, t });
    const seek = $('.mnow-seek', now);
    seek.disabled = !Number.isFinite(d) || d <= 0;
    if (!seek.disabled) { seek.max = d; seek.value = t; seek.setAttribute('aria-valuetext', `${fmtTime(t)} of ${fmtTime(d)}`); }
    $('.mnow-elapsed', now).textContent = fmtTime(t);
    $('.mnow-duration', now).textContent = fmtTime(Number.isFinite(d) ? d : 0);
    if (t > 1 && peekNext()?.id !== st.preloading) schedulePreload();
    const fadeOut = pref('fadeOut');
    if (fadeOut > 0 && !fadingOut && !audio.paused && Number.isFinite(d) && d > fadeOut * 2 && d - t <= fadeOut) {
      fadingOut = true;
      fader.ramp(0, d - t);
    }
    syncLyrics();
    if (st.source?.radio && st.queue.length - st.index <= 3) extendRadio();
    if (navigator.mediaSession?.setPositionState && d && isFinite(d) && ctx.musicOwnsSession()) {
      try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(t, d), playbackRate: 1 }); } catch {}
    }
  }

  // ---------------- playback ----------------
  function load(index, { autoplay = true, start = 0 } = {}) {
    if (index < 0 || index >= st.queue.length) return;
    st.index = index;
    const version = ++loadVersion;
    st.wantPlay = false;
    audio.pause();
    retried = '';
    clearTimeout(preloadTimer);
    st.preloading = null;
    preparing = null;
    fadeInPending = true; fadingOut = false;
    fader.set(pref('fadeIn') > 0 ? 0 : 1);
    $('.mnow-cache', now).textContent = '';
    const t = cur();
    preloader.pin(t.id);
    audio.src = preloader.get(t.id) || `/api/audio/${t.id}`;
    audio.onloadedmetadata = () => { if (loadVersion === version && start) audio.currentTime = start; tick(); };
    bar.classList.add('buffering');
    now.classList.add('buffering');
    persist();
    renderBar();
    mediaSession();
    if (autoplay) play(); else { st.wantPlay = false; syncPlayState(); }
  }

  function play() {
    if (!cur()) return;
    ctx.onMusicStart();
    if (!ctx.musicOwnsSession()) mediaSession();
    st.wantPlay = true;
    const version = loadVersion;
    visualizer.connect();
    // Resuming (or cancelling a pause fade): bring the volume back. A new song fades in once it is actually playing.
    if (!fadeInPending) { fadingOut = false; fader.ramp(1, pref('fadePause') ? 0.3 : 0); }
    audio.play().catch((e) => { if (version === loadVersion && e.name !== 'AbortError') { st.wantPlay = false; syncPlayState(); toast('Playback failed: ' + e.message); } });
    syncPlayState();
  }
  function pause() {
    st.wantPlay = false;
    syncPlayState();
    if (!pref('fadePause') || audio.paused || !visualizer.output) return audio.pause();
    const version = loadVersion;
    fader.ramp(0, 0.3).then(() => { if (!st.wantPlay && version === loadVersion) audio.pause(); });
  }
  const toggle = () => (st.wantPlay ? pause() : play());

  function peekNext() {
    if (st.repeat === 'one') return cur();
    if (st.index + 1 < st.queue.length) return st.queue[st.index + 1];
    return st.repeat === 'all' ? st.queue[0] : null;
  }
  function next(auto = false) {
    if (auto && st.repeat === 'one') { audio.currentTime = 0; fadeInPending = true; fadingOut = false; fader.set(pref('fadeIn') > 0 ? 0 : 1); return play(); }
    if (st.index + 1 < st.queue.length) return load(st.index + 1);
    if (st.repeat === 'all' && st.queue.length) return load(0);
    if (!auto) toast('End of queue');
    pause();
  }
  function prev() {
    if (audio.currentTime > 3 || st.index === 0) { audio.currentTime = 0; return; }
    load(st.index - 1);
  }

  audio.addEventListener('timeupdate', tick);
  audio.addEventListener('progress', tick);
  audio.addEventListener('seeked', () => {
    // Seeking back out of the end-of-song fade restores the volume.
    if (fadingOut && audio.duration - audio.currentTime > pref('fadeOut')) { fadingOut = false; fader.ramp(1, 0.15); }
    tick();
  });
  audio.addEventListener('durationchange', tick);
  audio.addEventListener('ended', () => next(true));
  audio.addEventListener('waiting', () => { bar.classList.add('buffering'); now.classList.add('buffering'); visualizer.update({ playing: false }); });
  audio.addEventListener('playing', () => {
    if (fadeInPending) { fadeInPending = false; fader.ramp(1, pref('fadeIn'), { from: 0 }); }
    bar.classList.remove('buffering'); now.classList.remove('buffering'); visualizer.update({ open: !now.hidden, playing: true }); schedulePreload(); });
  audio.addEventListener('pause', () => { if (st.wantPlay && !audio.ended && audio.readyState > 2 && !audio.seeking) { st.wantPlay = false; syncPlayState(); } });
  audio.addEventListener('play', () => { if (!st.wantPlay) { st.wantPlay = true; ctx.onMusicStart(); syncPlayState(); } });
  let retried = '';
  audio.addEventListener('error', () => {
    const t = cur();
    if (!t || !audio.src) return;
    if (retried !== t.id) {
      retried = t.id;
      const at = audio.currentTime, version = loadVersion;
      audio.src = `/api/audio/${t.id}?r=${Date.now()}`;
      audio.onloadedmetadata = () => { if (version === loadVersion && at) audio.currentTime = at; tick(); };
      if (st.wantPlay) audio.play().catch(() => {});
      return;
    }
    toast(`Couldn't play “${t.title}” — skipping`);
    setTimeout(() => { if (cur()?.id === t.id) next(true); }, 800);
  });

  // Seek bar (pointer drag).
  const seekTo = (e) => {
    const r = ui.seek.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const d = audio.duration || cur()?.seconds || 0;
    if (d) { audio.currentTime = f * d; tick(); }
  };
  ui.seek.addEventListener('pointerdown', (e) => {
    ui.seek.setPointerCapture(e.pointerId);
    ui.seek.classList.add('drag');
    seekTo(e);
    const mv = (ev) => seekTo(ev);
    const up = () => { ui.seek.classList.remove('drag'); ui.seek.removeEventListener('pointermove', mv); };
    ui.seek.addEventListener('pointermove', mv);
    ui.seek.addEventListener('pointerup', up, { once: true });
  });
  function syncVolume() {
    for (const input of [ui.vol, $('.mnow-volume input', now)]) {
      input.value = audio.muted ? 0 : st.volume;
      input.setAttribute('aria-valuetext', `${Math.round(Number(input.value) * 100)}%`);
    }
    $('.mnow-volume output', now).textContent = `${Math.round((audio.muted ? 0 : st.volume) * 100)}%`;
    for (const container of [bar, now]) {
      const b = $('[data-m="mute"]', container);
      b.innerHTML = audio.muted ? I.mute : I.vol;
      b.setAttribute('aria-label', audio.muted ? 'Unmute music' : 'Mute music');
    }
  }
  for (const input of [ui.vol, $('.mnow-volume input', now)]) input.addEventListener('input', () => {
    st.volume = audio.volume = Number(input.value); audio.muted = false;
    store.set('m.volume', st.volume); syncVolume();
  });
  $('.mnow-seek', now).addEventListener('input', e => { audio.currentTime = Number(e.target.value); tick(); });

  function schedulePreload() {
    const nextTrack = peekNext();
    if (!nextTrack || nextTrack.id === cur()?.id || !st.wantPlay) { $('.mnow-cache', now).textContent = ''; return; }
    if (preloader.get(nextTrack.id)) { $('.mnow-cache', now).textContent = 'Next song ready'; return; }
    if (st.preloading === nextTrack.id) return;
    clearTimeout(preloadTimer);
    st.preloading = nextTrack.id;
    preloadTimer = setTimeout(async () => {
      const id = nextTrack.id;
      $('.mnow-cache', now).textContent = 'Preparing your next song…';
      const ready = await preloader.warm(id);
      if (peekNext()?.id === id) $('.mnow-cache', now).textContent = ready ? 'Next song ready' : 'Streaming on demand';
      prepareAhead();
      for (const t of upcoming(2)) getLyrics(t.id).catch(() => {});
    }, 1200);
  }

  // Songs after the next one: downloaded to the server's disk cache one at a time, so skipping
  // several songs ahead still starts immediately without holding them all in memory here.
  async function prepareAhead() {
    const run = preparing = {};
    for (const t of upcoming(pref('ahead')).slice(1)) {
      if (preparing !== run || !st.wantPlay) return;
      const ok = await api(`/api/audio/${t.id}/prepare`, { method: 'POST', body: {} }).then(() => true, () => false);
      if (!ok) return;
    }
  }
  function upcoming(n) {
    const out = [];
    if (st.repeat === 'one') return out;
    for (let i = 1; i <= n && i < st.queue.length; i++) {
      const j = st.index + i;
      if (j >= st.queue.length && st.repeat !== 'all') break;
      out.push(st.queue[j % st.queue.length]);
    }
    return out;
  }

  function mediaSession() {
    const t = cur();
    if (!('mediaSession' in navigator) || !t) return;
    ctx.claimSession('music');
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.subtitle || '', album: t.album?.name || '', artwork: [{ src: t.thumb.replace(/=w\d+-h\d+/, '=w544-h544'), sizes: '544x544' }] });
    const ms = navigator.mediaSession;
    const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch {} };
    set('play', play); set('pause', pause);
    set('previoustrack', prev); set('nexttrack', () => next());
    set('seekto', (d) => { audio.currentTime = d.seekTime; });
    set('seekbackward', (d) => { audio.currentTime -= d.seekOffset || 10; });
    set('seekforward', (d) => { audio.currentTime += d.seekOffset || 10; });
  }

  // ---------------- queue building ----------------
  function setQueue(list, index = 0, source = null, { shuffle = false } = {}) {
    let q = list.filter(playable).map(clean);
    if (!q.length) return toast('Nothing playable here');
    let i = Math.max(0, q.findIndex((x) => x.id === list[index]?.id));
    const rnd = () => Math.random() - 0.5;
    if (shuffle === 'all') { q.sort(rnd); i = 0; }
    else if (shuffle) { const first = q.splice(i, 1)[0]; q = [first, ...q.sort(rnd)]; i = 0; }
    st.queue = q;
    st.source = source;
    st.shuffle = !!shuffle;
    load(i);
  }
  const clean = (x) => ({ kind: x.kind, id: x.id, title: x.title, subtitle: x.subtitle || x.artists?.map((a) => a.name).join(', ') || '', artists: x.artists || [], album: x.album || null, thumb: x.thumb || `https://i.ytimg.com/vi/${x.id}/hqdefault.jpg`, duration: x.duration || '', seconds: x.seconds || 0 });

  // A single song starts a radio (like YouTube Music does).
  async function startRadio(it) {
    st.queue = [clean(it)];
    st.source = { title: `Radio · ${it.title}`, radio: true, playlistId: '' };
    st.shuffle = false;
    load(0);
    const r = await api(`/api/music/upnext/${it.id}`).catch(() => null);
    if (!r || cur()?.id !== it.id) return;
    st.source.playlistId = r.playlistId;
    st.queue.push(...r.items.filter((x) => x.id !== it.id).map(clean));
    persist();
    renderBar();
  }
  async function extendRadio() {
    if (st.loadingMore || !st.source?.playlistId) return;
    st.loadingMore = true;
    const last = st.queue[st.queue.length - 1];
    const r = await api(`/api/music/upnext/${last.id}?list=${encodeURIComponent(st.source.playlistId)}`).catch(() => null);
    const have = new Set(st.queue.map((x) => x.id));
    if (r) st.queue.push(...r.items.filter((x) => !have.has(x.id)).map(clean));
    persist();
    if (!now.hidden && st.view === 'next') renderNow();
    schedulePreload();
    setTimeout(() => (st.loadingMore = false), r?.items?.length ? 0 : 60000);
  }
  async function playCollection(it, { shuffle = false, radio = false } = {}) {
    toast(shuffle ? 'Shuffling…' : 'Loading…', 1200);
    if (it.kind === 'album') {
      const a = await api(`/api/music/album/${it.id}`);
      if (radio && a.playlistId) return playList(a.playlistId, `Radio · ${a.title}`, true);
      return setQueue(a.tracks, 0, { title: a.title, href: `#/music/album/${it.id}` }, { shuffle: shuffle && 'all' });
    }
    if (it.kind === 'playlist') return playList(it.id, it.title, radio, shuffle);
    if (it.kind === 'artist') {
      const a = await api(`/api/music/artist/${it.id}`);
      if (radio && a.radioId) return playList(a.radioId, `Radio · ${a.title}`, true);
      if (a.songsPlaylist) return playList(a.songsPlaylist, a.title, false, true);
      return setQueue(a.sections[0]?.items || [], 0, { title: a.title }, { shuffle: 'all' });
    }
    if (playable(it)) return radio ? startRadio(it) : setQueue([it], 0, { title: it.title });
  }
  async function playList(id, title, radio = false, shuffle = false) {
    if (radio || /^RD/.test(id)) {
      const r = await api(`/api/music/upnext?list=${encodeURIComponent(id)}`).catch(() => null);
      if (r?.items?.length) return setQueue(r.items, 0, { title, radio: true, playlistId: r.playlistId || id });
    }
    const p = await api(`/api/music/playlist/${id}`);
    setQueue(p.items, 0, { title: title || p.title, href: `#/music/playlist/${id}` }, { shuffle: shuffle && 'all' });
    let next = p.next;
    const listId = st.source;
    while (next && st.source === listId && st.queue.length < 1000) {
      const page = await api(`/api/more/${next}`).catch(() => null);
      if (!page || st.source !== listId) break;
      const add = page.items.filter(playable).map(clean);
      if (shuffle) add.sort(() => Math.random() - 0.5);
      st.queue.push(...add);
      next = page.next;
    }
    persist();
  }
  function addToQueue(it, playNext) {
    const c = clean(it);
    if (!st.queue.length) return setQueue([it], 0, { title: 'Queue' });
    st.queue.splice(playNext ? st.index + 1 : st.queue.length, 0, c);
    persist();
    schedulePreload();
    toast(playNext ? 'Playing next' : 'Added to queue');
    if (!now.hidden) renderNow();
  }
  function shuffleRest() {
    st.shuffle = !st.shuffle;
    if (st.shuffle) {
      const rest = st.queue.splice(st.index + 1).sort(() => Math.random() - 0.5);
      st.queue.push(...rest);
      toast('Shuffled');
    }
    persist();
    renderBar();
  }

  async function rate(kind) {
    const t = cur();
    if (!t) return;
    if (!ctx.me().signedIn) return toast('Sign in to like songs');
    const on = kind === 'like' ? st.liked : st.disliked;
    const other = kind === 'like' ? st.disliked : st.liked;
    const turnOn = !on.has(t.id);
    await api(`/api/rate/${t.id}`, { method: 'POST', body: { rating: turnOn ? kind : 'none' } }).catch((e) => toast(e.message));
    turnOn ? on.add(t.id) : on.delete(t.id);
    other.delete(t.id);
    store.set('m.liked', [...st.liked].slice(-2000));
    store.set('m.disliked', [...st.disliked].slice(-2000));
    if (kind === 'dislike' && turnOn) next();
    renderBar();
    toast(turnOn ? (kind === 'like' ? 'Added to Liked music' : 'Disliked') : 'Removed');
  }

  function itemMenu(anchor, it) {
    const items = [];
    if (playable(it)) {
      items.push(['Start radio', I.radio, () => startRadio(it)]);
      items.push(['Play next', I.queue, () => addToQueue(it, true)]);
      items.push(['Add to queue', I.queue, () => addToQueue(it, false)]);
      items.push(['Watch video', I.video, () => ctx.go(`#/watch?v=${it.id}`)]);
      items.push(['Download audio', I.dl, () => ctx.download(it)]);
      if (it.album?.id) items.push(['Go to album', I.album, () => ctx.go(`#/music/album/${it.album.id}`)]);
      if (it.artists?.[0]?.id) items.push(['Go to artist', I.artist, () => ctx.go(`#/music/artist/${it.artists[0].id}`)]);
      items.push(['Copy link', I.link, () => navigator.clipboard.writeText(`https://music.youtube.com/watch?v=${it.id}`).then(() => toast('Link copied'))]);
    } else {
      items.push(['Play', I.play, () => playCollection(it)]);
      items.push(['Shuffle', I.shuffle, () => playCollection(it, { shuffle: true })]);
      items.push(['Start radio', I.radio, () => playCollection(it, { radio: true })]);
    }
    ctx.dropdown(anchor, items);
  }

  // ---------------- now playing panel ----------------
  function getLyrics(id) {
    if (!lyricsCache.has(id)) {
      const track = st.queue.find((x) => x.id === id) || cur();
      // Only the playing song has a real audio duration; upcoming ones use the listed length.
      const params = new URLSearchParams({ title: track?.title || '', artist: track?.artists?.map(a => a.name).join(', ') || '', album: track?.album?.name || '', duration: String((cur()?.id === id && audio.duration) || track?.seconds || 0) });
      const promise = api(`/api/music/lyrics/${id}?${params}`).catch(error => { lyricsCache.delete(id); throw error; });
      lyricsCache.set(id, promise);
      if (lyricsCache.size > 30) lyricsCache.delete(lyricsCache.keys().next().value);
    }
    return lyricsCache.get(id);
  }
  function renderNow() {
    const t = cur();
    if (!t) { toggleNow(false); return; }
    if (now.dataset.track !== t.id) {
      now.dataset.track = t.id;
      const art = t.thumb.replace(/=w\d+-h\d+/, '=w1080-h1080');
      $('.mnow-cover img', now).src = art;
      $('.mnow-backdrop img', now).src = art;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('.mnow-cover', now).animate([{ opacity: 0, transform: 'translateY(16px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 550, easing: 'cubic-bezier(.2,.7,.2,1)' });
    }
    $('.mnow-meta h2', now).textContent = t.title;
    $('.mnow-sub', now).innerHTML = byline(t) + (t.album?.name ? ' · ' + esc(t.album.name) : '');
    $('.mnow-origin', now).textContent = st.source?.title || 'Your queue';
    const shuffle = $('[data-m="shuffle"]', now);
    shuffle.classList.toggle('on', st.shuffle);
    shuffle.setAttribute('aria-pressed', String(st.shuffle));
    const repeat = $('[data-m="repeat"]', now);
    repeat.innerHTML = st.repeat === 'one' ? I.repeat1 : I.repeat;
    repeat.classList.toggle('on', st.repeat !== 'off');
    repeat.setAttribute('aria-label', { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[st.repeat]);
    now.querySelectorAll('[data-tab]').forEach(b => {
      const selected = b.dataset.tab === st.view;
      b.classList.toggle('on', selected);
      b.setAttribute('aria-selected', String(selected));
    });
    const body = $('.mnow-body', now);
    body.setAttribute('aria-labelledby', 'm-tab-' + st.view);
    const signature = [t.id, st.view, ...st.queue.map(x => x.id)].join(':');
    if (body.dataset.content === signature) return;
    body.dataset.content = signature;
    body.scrollTop = 0;
    timedLyrics = []; activeLyric = -2; lyricsTrack = null; lyricsNeedCenter = true; lyricsReadUntil = 0;
    if (st.view === 'next') {
      body.innerHTML = `<div class="mnow-src">${st.queue.length} songs in your queue</div><div class="m-rows tight">${st.queue.map((x, i) => row(x, { idx: i, queue: true })).join('')}</div>`;
    } else {
      body.innerHTML = '<div class="lyrics-loading"><span class="mnow-eyebrow">FINDING THE WORDS</span><div class="spinner"></div></div>';
      const id = t.id;
      getLyrics(id).then(l => {
        if (cur()?.id !== id || st.view !== 'lyrics' || body.dataset.content !== signature) return;
        timedLyrics = parseLrc(l.syncedLyrics);
        lyricsTrack = id;
        if (l.metadata?.artist && (!t.artists?.length || /^\d+:\d+/.test(t.subtitle))) {
          t.subtitle = l.metadata.artist;
          t.artists = [{ name: l.metadata.artist }];
          ui.sub.innerHTML = byline(t);
          $('.mnow-sub', now).innerHTML = byline(t);
          persist();
        }
        if (timedLyrics.length) {
          body.innerHTML = `<div class="lyrics timed-lyrics" aria-label="Time-synced lyrics">${timedLyrics.map((line, index) => `<button class="lyric-line${line.text ? '' : ' instrumental'}" data-lyric="${index}" aria-label="${esc(line.text || 'Instrumental')} — ${fmtTime(line.time)}">${esc(line.text || '♪')}</button>`).join('')}</div><div class="lyrics-credit">${esc(l.source || 'LRCLIB')} · Time-synced lyrics<span>Click a line to jump to it</span></div><button class="lyrics-follow" hidden>Follow lyrics ↓</button>`;
          syncLyrics(true);
        } else {
          body.innerHTML = l.text ? `<div class="lyrics">${l.text.split(/\n\s*\n/).map(verse => `<p>${esc(verse)}</p>`).join('')}</div><div class="lyrics-credit">${esc(l.source || 'Lyrics provided by YouTube Music')}<span>Timing unavailable for this recording</span></div>` : '<div class="lyrics-empty"><span class="mnow-eyebrow">JUST THE MUSIC</span><h3>No lyrics for this song</h3><p>Settle in and enjoy the sound.</p></div>';
        }
      }).catch(() => {
        if (cur()?.id !== id || st.view !== 'lyrics') return;
        body.innerHTML = '<div class="lyrics-empty"><h3>Lyrics couldn’t load</h3><p>You can keep listening.</p><button class="btn" data-lyrics-retry>Try again</button></div>';
      });
    }
  }
  function syncLyrics(force = false) {
    if (now.hidden || st.view !== 'lyrics' || lyricsTrack !== cur()?.id || !timedLyrics.length) return;
    const index = lyricIndex(timedLyrics, audio.currentTime || 0);
    const body = $('.mnow-body', now);
    if (index !== activeLyric) {
      activeLyric = index;
      body.querySelectorAll('[data-lyric]').forEach((line, n) => {
        line.classList.toggle('active', n === index);
        line.classList.toggle('past', n < index);
        if (n === index) line.setAttribute('aria-current', 'true'); else line.removeAttribute('aria-current');
      });
      lyricsNeedCenter = true;
    }
    const following = force || Date.now() >= lyricsReadUntil;
    const follow = $('.lyrics-follow', now);
    if (follow) follow.hidden = following;
    const line = body.querySelector(`[data-lyric="${Math.max(0, index)}"]`);
    if (line && following && (lyricsNeedCenter || force)) {
      const top = body.scrollTop + line.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight * .34;
      body.scrollTo({ top: Math.max(0, top), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      lyricsNeedCenter = false;
    }
  }
  for (const event of ['wheel', 'touchstart']) $('.mnow-body', now).addEventListener(event, () => {
    lyricsReadUntil = Date.now() + 7000; lyricsNeedCenter = true;
    const follow = $('.lyrics-follow', now); if (follow) follow.hidden = false;
  }, { passive: true });
  now.addEventListener('click', e => {
    const line = e.target.closest('[data-lyric]');
    if (line) {
      const cue = timedLyrics[Number(line.dataset.lyric)];
      if (cue && lyricsTrack === cur()?.id) { audio.currentTime = cue.time; lyricsReadUntil = 0; syncLyrics(true); tick(); }
    }
    if (e.target.closest('.lyrics-follow')) { lyricsReadUntil = 0; syncLyrics(true); }
  });
  now.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { st.view = tab.dataset.tab; renderNow(); }
  });
  const toggleNow = (force) => {
    now.hidden = force === undefined ? !now.hidden : !force;
    const open = !now.hidden;
    document.body.classList.toggle('mnow-open', open);
    $('[data-m="expand"]', bar).innerHTML = open ? I.down : I.up;
    for (const element of document.querySelectorAll('body > main, body > header, body > nav, .mbar')) element.inert = open;
    visualizer.update({ open, playing: st.wantPlay && !audio.paused });
    if (open) { renderNow(); tick(); $('[data-m="expand"]', now).focus(); }
    else if (document.fullscreenElement === now) document.exitFullscreen().catch(() => {});
  };
  now.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); toggleNow(false); $('[data-m="expand"]', bar).focus(); return; }
    if (e.key === 'Tab') {
      const controls = [...now.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')].filter(el => el.getClientRects().length);
      if (e.shiftKey && document.activeElement === controls[0]) { e.preventDefault(); controls.at(-1)?.focus(); }
      else if (!e.shiftKey && document.activeElement === controls.at(-1)) { e.preventDefault(); controls[0]?.focus(); }
    }
    if (!e.target.closest('input, textarea, button, a')) {
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5)); tick(); }
    }
  });
  document.addEventListener('fullscreenchange', () => $('[data-m="fullscreen"]', now).setAttribute('aria-label', document.fullscreenElement === now ? 'Exit fullscreen' : 'Enter fullscreen'));

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) { if (!e.target.closest('a, input, .mbar-seek') && e.target.closest('.mbar-c')) toggleNow(); return; }
    const k = b.dataset.m;
    if (k === 'toggle') toggle();
    else if (k === 'next') next();
    else if (k === 'prev') prev();
    else if (k === 'like' || k === 'dislike') rate(k);
    else if (k === 'shuffle') shuffleRest();
    else if (k === 'repeat') { st.repeat = { off: 'all', all: 'one', one: 'off' }[st.repeat]; store.set('m.repeat', st.repeat); renderBar(); }
    else if (k === 'mute') { audio.muted = !audio.muted; syncVolume(); }
    else if (k === 'expand') toggleNow();
    else if (k === 'menu') itemMenu(b, cur());
  });
  now.addEventListener('click', e => {
    if (e.target.closest('[data-lyrics-retry]')) { $('.mnow-body', now).dataset.content = ''; renderNow(); return; }
    const control = e.target.closest('[data-m]');
    if (!control) return;
    const k = control.dataset.m;
    if (k === 'expand') { toggleNow(false); $('[data-m="expand"]', bar).focus(); }
    else if (k === 'toggle') toggle();
    else if (k === 'next') next();
    else if (k === 'prev') prev();
    else if (k === 'shuffle') shuffleRest();
    else if (k === 'repeat') { st.repeat = { off: 'all', all: 'one', one: 'off' }[st.repeat]; store.set('m.repeat', st.repeat); renderBar(); }
    else if (k === 'mute') { audio.muted = !audio.muted; syncVolume(); }
    else if (k === 'fullscreen') {
      const operation = document.fullscreenElement === now ? document.exitFullscreen() : now.requestFullscreen?.();
      operation?.catch(() => toast('Fullscreen is unavailable in this browser'));
    } else if (k === 'visualizer') {
      const enabled = control.getAttribute('aria-pressed') !== 'true';
      control.setAttribute('aria-pressed', String(enabled)); visualizer.update({ enabled });
    }
  });

  // ---------------- rendering helpers ----------------
  function row(it, { idx, list, queue: inQueue = false, num = false, art = true } = {}) {
    const k = ref(it);
    const isNow = inQueue ? idx === st.index : cur()?.id === it.id;
    return `<div class="m-row${isNow ? ' now' : ''}" data-ref="${k}" data-id="${esc(it.id)}"${list ? ` data-list="${list}" data-idx="${idx}"` : ''}${inQueue ? ` data-qidx="${idx}"` : ''}>
      ${num ? `<span class="m-num">${esc(it.index || idx + 1)}</span>` : ''}
      ${art ? `<span class="m-art"><img loading="lazy" src="${esc(it.thumb)}" alt=""><span class="m-art-play">${isNow && st.wantPlay ? '<i class="eq"><b></b><b></b><b></b></i>' : I.play}</span></span>` : ''}
      <div class="m-row-text"><div class="m-row-title">${esc(it.title)}${it.kind === 'video' ? ' <span class="pill">Video</span>' : ''}</div><div class="m-row-sub">${byline(it)}${it.plays ? ' • ' + esc(it.plays) : ''}</div></div>
      ${it.album?.name && !inQueue ? `<a class="m-row-album" href="#/music/album/${esc(it.album.id)}">${esc(it.album.name)}</a>` : ''}
      <span class="m-row-dur">${esc(it.duration)}</span>
      ${inQueue ? `<button class="icon-btn" data-qremove title="Remove">${I.close}</button>` : `<button class="icon-btn" data-mmenu title="More">${I.dots}</button>`}
    </div>`;
  }
  function tile(it) {
    const k = ref(it);
    const href = hrefOf(it);
    const round = it.kind === 'artist';
    const open = playable(it) ? `data-play="${k}"` : `href="${href}"`;
    return `<div class="m-tile${round ? ' round' : ''}${it.kind === 'video' ? ' wide' : ''}" data-ref="${k}">
      <a class="m-tile-art" ${open}><img loading="lazy" src="${esc(it.thumb)}" alt=""><button class="m-tile-play" data-play="${k}" title="Play">${I.play}</button></a>
      <a class="m-tile-title" ${open}>${esc(it.title)}</a>
      <div class="m-tile-sub">${esc(it.subtitle)}</div>
    </div>`;
  }
  function renderSection(s) {
    if (!s?.items?.length) return '';
    const list = s.layout === 'rows' ? ref(s.items) : '';
    const head = `<div class="m-shelf-head">${s.strapline ? `<div class="muted small">${esc(s.strapline)}</div>` : ''}<h2>${esc(s.title)}</h2>
      ${s.layout === 'cards' ? `<span class="m-shelf-nav"><button class="icon-btn" data-scroll="-1">${I.prev.replace('M6 5v14', '')}</button><button class="icon-btn" data-scroll="1">${I.next.replace('M18 5v14', '')}</button></span>` : ''}</div>`;
    if (s.layout === 'moods') return `<section class="m-shelf">${head}<div class="m-moods">${s.items.map((m) => `<a class="m-mood" href="${hrefOf(m)}" style="--c:${m.color ? '#' + (m.color >>> 0).toString(16).padStart(8, '0').slice(2) : 'var(--accent)'}">${esc(m.title)}</a>`).join('')}</div></section>`;
    if (s.layout === 'rows') return `<section class="m-shelf">${head}<div class="m-rows grid3">${s.items.map((it, i) => row(it, { idx: i, list })).join('')}</div></section>`;
    return `<section class="m-shelf">${head}<div class="m-carousel">${s.items.map(tile).join('')}</div></section>`;
  }
  function highlightRows() {
    const t = cur();
    document.querySelectorAll('.m-row').forEach((r) => {
      const on = r.dataset.qidx != null ? Number(r.dataset.qidx) === st.index : r.dataset.id === t?.id;
      r.classList.toggle('now', on);
      const p = r.querySelector('.m-art-play');
      if (p) p.innerHTML = on && st.wantPlay ? '<i class="eq"><b></b><b></b><b></b></i>' : I.play;
    });
  }
  audio.addEventListener('play', highlightRows);
  audio.addEventListener('pause', highlightRows);

  // One click handler for every music element on the page.
  document.addEventListener('click', async (e) => {
    const t = e.target;
    const sc = t.closest('[data-scroll]');
    if (sc) { const c = sc.closest('.m-shelf').querySelector('.m-carousel'); c.scrollBy({ left: Number(sc.dataset.scroll) * c.clientWidth * 0.9, behavior: 'smooth' }); return; }
    const menu = t.closest('[data-mmenu]');
    if (menu) { e.preventDefault(); return itemMenu(menu, reg.get(menu.closest('[data-ref]').dataset.ref)); }
    const qr = t.closest('[data-qremove]');
    if (qr) {
      const i = Number(qr.closest('[data-qidx]').dataset.qidx);
      if (i === st.index) return toast('That song is playing');
      st.queue.splice(i, 1);
      if (i < st.index) st.index--;
      persist();
      schedulePreload();
      return renderNow();
    }
    const pl = t.closest('[data-play]');
    if (pl) {
      e.preventDefault();
      const it = reg.get(pl.dataset.play);
      if (it) (playable(it) ? startRadio(it) : playCollection(it).catch((err) => toast(err.message)));
      return;
    }
    const rw = t.closest('.m-row');
    if (rw && !t.closest('a, button')) {
      if (rw.dataset.qidx != null) return load(Number(rw.dataset.qidx));
      const it = reg.get(rw.dataset.ref);
      if (cur()?.id === it.id) return toggle();
      if (rw.dataset.list) { const list = reg.get(rw.dataset.list); const src = reg.get(rw.closest('[data-src]')?.dataset.src || '') || { title: 'Songs' }; return src.radioEach ? startRadio(it) : setQueue(list, Number(rw.dataset.idx), src); }
      return startRadio(it);
    }
    const hp = t.closest('[data-hero]');
    if (hp) { const it = reg.get(hp.dataset.ref); const how = hp.dataset.hero; playCollection(it, { shuffle: how === 'shuffle', radio: how === 'radio' }).catch((err) => toast(err.message)); }
  });

  // ---------------- pages ----------------
  const loading = () => { main.innerHTML = '<div class="spinner"></div>'; };

  async function viewHome(r, t) {
    loading();
    const chip = r.q.chip || '';
    const d = await api('/api/music/home' + (chip ? '?chip=' + encodeURIComponent(chip) : ''));
    if (ctx.stale(t)) return;
    const src = ref({ title: 'Quick picks', radioEach: true });
    main.innerHTML = `<div class="music-page">
      ${d.chips?.length ? `<div class="chips">${d.chips.map((c) => `<a class="chip ${c === chip ? 'on' : ''}" href="#/music${c === chip ? '' : '?chip=' + encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div>` : ''}
      <div id="m-secs" data-src="${src}">${d.sections.map(renderSection).join('')}</div></div>`;
    moreSections($('#m-secs'), d.next);
  }
  function moreSections(box, next) {
    if (!next) return;
    const s = document.createElement('div');
    s.className = 'sentinel';
    box.after(s);
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting || !next) return;
      io.disconnect();
      const page = await api(`/api/more/${next}`).catch(() => null);
      if (!page || !box.isConnected) return;
      box.insertAdjacentHTML('beforeend', page.sections.map(renderSection).join(''));
      next = page.next;
      if (next) io.observe(s); else s.remove();
    }, { rootMargin: '600px' });
    io.observe(s);
  }

  async function viewExplore(r, t) {
    loading();
    const d = await api('/api/music/explore');
    if (ctx.stale(t)) return;
    const src = ref({ title: 'Explore', radioEach: true });
    main.innerHTML = `<div class="music-page" data-src="${src}"><h1 class="page-title">Explore</h1>${d.sections.map(renderSection).join('')}</div>`;
  }

  async function viewMood(r, t) {
    loading();
    const d = await api(`/api/music/mood/${encodeURIComponent(r.parts[2])}?params=${encodeURIComponent(r.q.params || '')}`);
    if (ctx.stale(t)) return;
    main.innerHTML = `<div class="music-page"><h1 class="page-title">${esc(d.title || r.q.title || 'Mood')}</h1>${d.sections.map(renderSection).join('') || '<div class="empty">Nothing here</div>'}</div>`;
  }

  async function viewSearch(r, t) {
    const q = r.q.q || '';
    const type = r.q.type || 'all';
    ctx.setSearch(q);
    loading();
    const d = await api(`/api/music/search?q=${encodeURIComponent(q)}&type=${type}`);
    if (ctx.stale(t)) return;
    const types = [['all', 'All'], ['song', 'Songs'], ['video', 'Videos'], ['album', 'Albums'], ['artist', 'Artists'], ['playlist', 'Playlists']];
    const chips = `<div class="chips">${types.map(([k, l]) => `<a class="chip ${k === type ? 'on' : ''}" href="#/music/search?q=${encodeURIComponent(q)}&type=${k}">${l}</a>`).join('')}</div>`;
    if (type !== 'all') {
      const rowsKind = type === 'song' || type === 'video';
      const list = ref(d.items);
      main.innerHTML = `<div class="music-page" data-src="${ref({ title: q, radioEach: true })}">${chips}${d.items.length ? (rowsKind ? `<div class="m-rows" id="m-list">${d.items.map((it, i) => row(it, { idx: i, list })).join('')}</div>` : `<div class="m-grid" id="m-list">${d.items.map(tile).join('')}</div>`) : '<div class="empty"><h2>No results</h2></div>'}</div>`;
      ctx.infinite($('#m-list'), d.next, { render: (its) => $('#m-list').insertAdjacentHTML('beforeend', rowsKind ? its.map((it, i) => row(it, { idx: i })).join('') : its.map(tile).join('')) });
      return;
    }
    const top = d.top;
    let topHtml = '';
    if (top) {
      const k = ref(top);
      const extra = top.extra?.length ? ref(top.extra) : '';
      topHtml = `<section class="m-top"><div class="m-top-card${top.kind === 'artist' ? ' round' : ''}" data-ref="${k}">
          <a class="m-top-art" ${playable(top) ? `data-play="${k}"` : `href="${hrefOf(top)}"`}><img src="${esc(top.thumb)}" alt=""></a>
          <div><div class="muted small">Top result</div><a class="m-top-title" ${playable(top) ? `data-play="${k}"` : `href="${hrefOf(top)}"`}>${esc(top.title)}</a><div class="muted">${esc(top.subtitle)}</div>
          <div class="btn-row" style="margin-top:14px">${playable(top) ? `<button class="btn primary" data-play="${k}">${I.play} Play</button>` : `<button class="btn primary" data-hero="shuffle" data-ref="${k}">${I.shuffle} Shuffle</button><button class="btn" data-hero="radio" data-ref="${k}">${I.radio} Radio</button>`}</div></div></div>
        ${extra ? `<div class="m-rows">${top.extra.map((it, i) => row(it, { idx: i, list: extra })).join('')}</div>` : ''}</section>`;
    }
    main.innerHTML = `<div class="music-page" data-src="${ref({ title: q, radioEach: true })}">${chips}${d.corrected ? `<p class="muted">Showing results for <b>${esc(d.corrected)}</b></p>` : ''}${topHtml}
      ${d.sections.map((s) => renderSection(s).replace('</h2>', `</h2>${s.type ? `<a class="link-btn" href="#/music/search?q=${encodeURIComponent(q)}&type=${s.type}">Show all</a>` : ''}`)).join('') || (top ? '' : '<div class="empty"><h2>No results</h2></div>')}</div>`;
  }

  function hero({ thumb, title, kicker, subtitle, author, authorId, description, it, round, extra = '' }) {
    const k = ref(it);
    return `<div class="m-hero${round ? ' round' : ''}">
      <img class="m-hero-art" src="${esc(thumb)}" alt="">
      <div class="m-hero-text">
        ${kicker ? `<div class="muted small upper">${esc(kicker)}</div>` : ''}
        <h1>${esc(title)}</h1>
        ${author ? `<div class="m-hero-author">${authorId ? `<a href="#/music/artist/${esc(authorId)}">${esc(author)}</a>` : esc(author)}</div>` : ''}
        <div class="muted small">${esc(subtitle || '')}</div>
        ${description ? `<p class="m-hero-desc clamp3">${esc(description)}</p>` : ''}
        <div class="btn-row" style="margin-top:16px">
          <button class="btn primary" data-hero="play" data-ref="${k}">${I.play} Play</button>
          <button class="btn" data-hero="shuffle" data-ref="${k}">${I.shuffle} Shuffle</button>
          <button class="btn" data-hero="radio" data-ref="${k}">${I.radio} Radio</button>
          ${extra}
        </div>
      </div></div>`;
  }

  async function viewAlbum(r, t) {
    loading();
    const id = r.parts[2];
    const a = await api(`/api/music/album/${id}`);
    if (ctx.stale(t)) return;
    const it = { kind: 'album', id, title: a.title };
    const list = ref(a.tracks);
    const src = ref({ title: a.title, href: `#/music/album/${id}` });
    main.innerHTML = `<div class="music-page">${hero({ ...a, kicker: a.subtitle.split(' • ')[0], subtitle: a.subtitle.split(' • ').slice(1).join(' • '), it, extra: `<button class="btn" id="m-dl" title="Download album">${I.dl}</button>` })}
      <div class="m-rows numbered" data-src="${src}">${a.tracks.map((x, i) => row(x, { idx: i, list, num: true, art: false })).join('')}</div>
      ${a.sections.map(renderSection).join('')}</div>`;
    $('#m-dl').onclick = () => (a.playlistId ? ctx.download({ id: a.playlistId, title: a.title, thumb: a.thumb, channel: a.author }) : toast('No download source'));
  }

  async function viewPlaylist(r, t) {
    loading();
    const id = r.parts[2];
    const p = await api(`/api/music/playlist/${id}`);
    if (ctx.stale(t)) return;
    const it = { kind: 'playlist', id, title: p.title };
    let all = p.items;
    const list = ref(all);
    const src = ref({ title: p.title || 'Playlist', href: `#/music/playlist/${id}` });
    main.innerHTML = `<div class="music-page">${hero({ ...p, thumb: p.thumb || p.items[0]?.thumb, title: p.title || (id === 'LM' ? 'Liked music' : 'Playlist'), kicker: 'Playlist', it, extra: `<button class="btn" id="m-dl" title="Download playlist">${I.dl}</button>` })}
      <div class="m-rows" id="m-list" data-src="${src}">${all.map((x, i) => row(x, { idx: i, list })).join('')}</div></div>`;
    $('#m-dl').onclick = () => ctx.download({ id, title: p.title, thumb: p.thumb, channel: p.author });
    ctx.infinite($('#m-list'), p.next, { render: (its) => { const start = all.length; all.push(...its); $('#m-list').insertAdjacentHTML('beforeend', its.map((x, i) => row(x, { idx: start + i, list })).join('')); } });
  }

  async function viewArtist(r, t) {
    loading();
    const id = r.parts[2];
    const a = await api(`/api/music/artist/${id}`);
    if (ctx.stale(t)) return;
    const it = { kind: 'artist', id, title: a.title };
    const k = ref(it);
    main.innerHTML = `<div class="music-page">
      <div class="m-artist" style="--img:url('${esc(a.thumb)}')"><div class="m-artist-in">
        <h1>${esc(a.title)}</h1>${a.subscribers ? `<div class="muted">${esc(a.subscribers)}</div>` : ''}
        ${a.description ? `<p class="clamp3">${esc(a.description)}</p>` : ''}
        <div class="btn-row"><button class="btn primary" data-hero="shuffle" data-ref="${k}">${I.shuffle} Shuffle</button><button class="btn" data-hero="radio" data-ref="${k}">${I.radio} Radio</button>${ctx.subscribeBtn(a.channelId, a.subscribed)}</div>
      </div></div>
      <div data-src="${ref({ title: a.title, radioEach: false })}">${a.sections.map((s) => renderSection(s).replace('</h2>', `</h2>${s.title === 'Top songs' && a.songsPlaylist ? `<a class="link-btn" href="#/music/playlist/${esc(a.songsPlaylist)}">Show all</a>` : ''}`)).join('')}</div></div>`;
  }

  async function viewLibrary(r, t) {
    loading();
    const me = ctx.me();
    if (!me.signedIn) { main.innerHTML = ctx.signinPrompt('your music library'); return; }
    const d = await api('/api/music/library');
    if (ctx.stale(t)) return;
    main.innerHTML = `<div class="music-page"><h1 class="page-title">Library</h1>
      <div class="chips"><a class="chip" href="#/music/playlist/LM">Liked music</a></div>
      <div data-src="${ref({ title: 'Liked music', href: '#/music/playlist/LM' })}">${d.sections.map(renderSection).join('') || '<div class="empty"><h2>Your library is empty</h2></div>'}</div></div>`;
  }

  const views = { '': viewHome, explore: viewExplore, mood: viewMood, search: viewSearch, album: viewAlbum, playlist: viewPlaylist, artist: viewArtist, library: viewLibrary };
  async function route(r, t) {
    toggleNow(false);
    return (views[r.parts[1] || ''] || viewHome)(r, t);
  }

  // Restore the last queue (paused) so a reload doesn't lose it.
  if (st.queue.length && st.index >= 0) {
    const pos = store.get('m.pos', null);
    load(st.index, { autoplay: false, start: pos?.id === cur()?.id ? pos.t : 0 });
  }

  return {
    route,
    pause: () => { if (st.wantPlay) pause(); },
    toggle,
    get active() { return !!cur(); },
    get playing() { return st.wantPlay; },
    closeNow: () => toggleNow(false),
    suggest: (q) => api('/api/music/suggest?q=' + encodeURIComponent(q)),
    playSuggestion: (it) => (playable(it) ? startRadio(it) : ctx.go(hrefOf(it))),
    hrefOf,
  };
}
