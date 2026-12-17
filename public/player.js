// Custom player. YouTube serves video and audio as separate streams above 360p,
// so a muted <video> and an <audio> element are kept in lock-step (the video is the clock).
import { fmtTime, store, toast, api } from './util.js';

const I = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M6 5v14M18 5 8 12l10 7z" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M18 5v14M6 5l10 7-10 7z" fill="currentColor"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6"/></svg>',
  cc: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
  mini: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="7" height="5" fill="currentColor"/></svg>',
  pip: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M14 13l4 4M18 13v4h-4"/></svg>',
  theater: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/></svg>',
  full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  exitfull: '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
};

const SB_NAMES = { sponsor: 'Sponsor', selfpromo: 'Self-promotion', interaction: 'Interaction reminder', intro: 'Intro', outro: 'Endcards', preview: 'Preview', music_offtopic: 'Non-music', filler: 'Filler' };

export class Player {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'player paused';
    this.el.tabIndex = 0;
    this.el.innerHTML = `
      <video playsinline preload="auto"></video>
      <audio preload="auto"></audio>
      <div class="poster"></div>
      <div class="big-state"><div class="loading"></div></div>
      <div class="flash"></div>
      <button class="skip-btn"></button>
      <div class="endcard"></div>
      <div class="preview"><div class="frame"></div><div class="pchap"></div><div class="ptime"></div></div>
      <div class="ctrls">
        <div class="bar"><input class="seek-input" type="range" min="0" max="100" step="0.1" value="0" aria-label="Seek video" disabled><svg class="heat" preserveAspectRatio="none" viewBox="0 0 1000 100"><path/></svg><div class="bar-track"><div class="bar-buf"></div><div class="bar-play"></div><div class="bar-marks"></div></div><div class="bar-knob"></div></div>
        <div class="ctrl-row">
          <button class="icon-btn seek-step" data-k="back" title="Back 10 seconds (j)">↶<small>10</small></button>
          <button class="icon-btn" data-k="play" title="Play (k)">${I.play}</button>
          <button class="icon-btn seek-step" data-k="forward" title="Forward 10 seconds (l)">↷<small>10</small></button>
          <div class="vol-wrap"><button class="icon-btn" data-k="mute" title="Mute (m)">${I.vol}</button><div class="vol"><input type="range" min="0" max="1" step="0.01" aria-label="Volume"></div><output class="vol-value" aria-live="off">100%</output></div>
          <span class="time">0:00 / 0:00</span>
          <span class="chap-name"></span>
          <span class="spacer"></span>
          <button class="icon-btn" data-k="cc" title="Subtitles (c)">${I.cc}</button>
          <button class="icon-btn" data-k="settings" title="Settings">${I.gear}</button>
          <button class="icon-btn" data-k="full" title="Full screen (f)">${I.full}</button>
        </div>
      </div>`;
    const $ = (s) => this.el.querySelector(s);
    for (const button of this.el.querySelectorAll('[data-k]')) button.setAttribute('aria-label', button.title);
    this.v = $('video');
    this.a = $('audio');
    this.v.muted = true;
    this.ui = { seek: $('.seek-input'), volumeValue: $('.vol-value'), bar: $('.bar'), buf: $('.bar-buf'), play: $('.bar-play'), knob: $('.bar-knob'), marks: $('.bar-marks'), heat: $('.heat path'), time: $('.time'), chap: $('.chap-name'), vol: $('.vol input'), preview: $('.preview'), frame: $('.preview .frame'), ptime: $('.preview .ptime'), pchap: $('.preview .pchap'), flash: $('.flash'), skip: $('.skip-btn'), end: $('.endcard'), poster: $('.poster') };
    this.handlers = {};
    this.volume = store.get('volume', 1);
    this.muted = store.get('muted', false);
    this.speed = 1;
    this.loop = false;
    this.audioOnly = store.get('audioOnly', false);
    this.ui.vol.value = this.volume;
    this.bind();
    this.applyVolume();
  }

  on(name, fn) { this.handlers[name] = fn; return this; }
  emit(name, ...args) { this.handlers[name]?.(...args); }

  // The element whose clock drives playback: video normally, audio in audio-only/offline-audio mode.
  get m() { return this.mode === 'audio' ? this.a : this.v; }
  get duration() { return this.m.duration || this.info?.duration || 0; }
  get time() { return (this.bg ? this.a : this.m).currentTime || 0; }

  async load(info, { start = 0, autoplay = true } = {}) {
    this.stopSync();
    this.wantPlay = false;
    this.cancelEndcard?.();
    this.v.pause();
    this.a.pause();
    this.videoFmt = null;
    this.audioFmt = null;
    this.info = info;
    this.sb = [];
    this.skipped = new Set();
    this.watchedReported = false;
    this.ui.end.classList.remove('show');
    this.ui.seek.disabled = true;
    this.ui.seek.value = 0;
    this.ui.poster.style.backgroundImage = `url("${info.thumbnail}")`;
    this.v.poster = info.thumbnail || '';
    for (const t of [...this.v.querySelectorAll('track')]) t.remove();
    this.hls?.destroy(); this.hls = null;
    this.storyboard = null;
    this.renderMarks();
    this.drawHeat();

    const f = info.formats;
    this.local = info.localFile;
    if (this.local) {
      this.mode = /\.(m4a|mp3|opus|ogg|flac|wav)$/i.test(this.local) ? 'audio' : 'muxed';
      this.a.removeAttribute('src');
      if (this.mode === 'audio') { this.v.removeAttribute('src'); this.a.src = this.local; this.el.classList.add('audio-only'); }
      else { this.v.src = this.local; this.v.muted = this.muted; this.v.volume = this.volume; this.el.classList.remove('audio-only'); }
    } else if (info.hls) {
      this.mode = 'muxed';
      this.el.classList.remove('audio-only');
      this.a.removeAttribute('src');
      this.v.muted = this.muted; this.v.volume = this.volume;
      if (window.Hls?.isSupported()) { this.hls = new Hls({ liveSyncDurationCount: 3 }); this.hls.loadSource(info.hls); this.hls.attachMedia(this.v); }
      else this.v.src = info.hls;
    } else if (!f.video.length && f.muxed.some((x) => !x.hls)) {
      this.mode = 'muxed';
      this.el.classList.remove('audio-only');
      this.a.removeAttribute('src');
      this.v.muted = this.muted; this.v.volume = this.volume;
      this.v.src = `/api/stream/${info.id}/${f.muxed.filter((x) => !x.hls).sort((a, b) => b.height - a.height)[0].id}`;
    } else {
      this.audioFmt = this.pickAudio(f.audio);
      this.a.src = `/api/stream/${info.id}/${this.audioFmt.id}`;
      this.videoFmt = this.pickVideo(f.video, store.get('quality', window.SETTINGS?.defaultQuality || 1080));
      this.setAudioOnly(this.audioOnly, true);
    }
    this.applyVolume();
    this.setRate(this.speed);
    this.seek(start);
    for (const s of info.subtitles || []) {
      const tr = document.createElement('track');
      tr.kind = 'subtitles'; tr.label = s.name; tr.srclang = s.lang.replace(/-orig$/, '');
      tr.src = `/api/captions/${info.id}/${encodeURIComponent(s.lang)}${s.auto ? '?auto=1' : ''}`;
      this.v.appendChild(tr);
    }
    this.restoreCaptions();
    this.startSync();
    if (autoplay) this.play(); else this.syncUI();
    this.mediaSession();
    if (!this.local) {
      api(`/api/sponsorblock/${info.id}`).then((s) => { if (this.info === info) { this.sb = s; this.renderMarks(); } }).catch(() => {});
      api(`/api/storyboard/${info.id}`).then((s) => { if (this.info === info) this.storyboard = s; }).catch(() => {});
    }
  }

  canPlay(type) { return !!document.createElement('video').canPlayType(type); }

  pickVideo(list, target) {
    const pref = window.SETTINGS?.preferCodec || 'auto';
    const ok = list.filter((x) => (x.ext === 'webm' ? this.canPlay('video/webm; codecs="vp9"') : this.canPlay(`video/mp4; codecs="${x.vcodec}"`)));
    const rank = (x) => {
      const c = /^avc/.test(x.vcodec) ? 'h264' : /^vp/.test(x.vcodec) ? 'vp9' : /^av01/.test(x.vcodec) ? 'av1' : 'other';
      const order = pref === 'auto' ? ['vp9', 'h264', 'av1'] : [pref, ...['vp9', 'h264', 'av1'].filter((y) => y !== pref)];
      return order.indexOf(c);
    };
    const pool = ok.length ? ok : list;
    const heights = [...new Set(pool.map((x) => x.height))].sort((a, b) => a - b);
    const limit = target === 'auto' ? 1080 : target;
    const h = heights.filter((x) => x <= limit).pop() ?? heights[0];
    return pool.filter((x) => x.height === h).sort((a, b) => rank(a) - rank(b) || (b.note.includes('Premium') - a.note.includes('Premium')) || b.tbr - a.tbr)[0];
  }

  pickAudio(list) {
    const opus = this.canPlay('audio/webm; codecs="opus"');
    const orig = list.filter((x) => x.langPref >= 10 || /original/i.test(x.note));
    const pool = (orig.length ? orig : list).filter((x) => opus || x.ext !== 'webm');
    return pool.sort((a, b) => (b.note.includes('Premium') - a.note.includes('Premium')) || b.abr - a.abr)[0] || list[0];
  }

  setAudioOnly(on, initial) {
    const t = initial ? null : this.time;
    this.audioOnly = on;
    store.set('audioOnly', on);
    this.mode = on ? 'audio' : 'split';
    this.el.classList.toggle('audio-only', on);
    this.v.muted = true;
    if (on) { this.v.pause(); this.v.removeAttribute('src'); this.v.load(); }
    else if (this.videoFmt) this.v.src = `/api/stream/${this.info.id}/${this.videoFmt.id}`;
    if (t != null) this.seek(t);
  }

  setQuality(fmt) {
    const t = this.time;
    this.videoFmt = fmt;
    store.set('quality', fmt.height);
    if (this.mode === 'audio') return;
    this.v.src = `/api/stream/${this.info.id}/${fmt.id}`;
    this.v.currentTime = t;
  }

  // Playback is intent-driven: play()/pause() set wantPlay, and reconcile() makes the
  // media elements match it. Only the element that is *not* buffering is ever held, so
  // the buffering one keeps loading and the pair can't deadlock.
  play() { this.wantPlay = true; this.reconcile(); this.syncUI(); }
  pause() { this.wantPlay = false; this.reconcile(); this.syncUI(); }
  toggle() { this.wantPlay ? this.pause() : this.play(); }
  seek(t) {
    t = Math.max(0, Math.min(t, (this.duration || Infinity) - 0.1));
    this.m.currentTime = t;
    if (this.mode === 'split') { this.v.currentTime = t; this.a.currentTime = t; }
  }
  // In a hidden tab Chrome may suspend muted video, so audio becomes the clock (unless PiP).
  get bg() { return this.mode === 'split' && document.hidden && !document.pictureInPictureElement; }
  ready(el) {
    if (el.readyState >= 3) return true;
    const t = el.currentTime, b = el.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && b.end(i) >= Math.min(t + 1, (el.duration || t + 1) - 0.1)) return el.readyState >= 1;
    return false;
  }
  reconcile() {
    const v = this.v, a = this.a;
    const start = (el) => { if (el.paused) el.play().catch((e) => { if (e.name === 'NotAllowedError') { this.wantPlay = false; this.syncUI(); } }); };
    if (this.mode !== 'split') {
      if (this.wantPlay) start(this.m); else if (!this.m.paused) this.m.pause();
      return;
    }
    if (!this.wantPlay) { v.pause(); a.pause(); this.el.classList.remove('buffering'); return; }
    if (this.bg) { if (!v.paused) v.pause(); start(a); return; }
    const vr = this.ready(v), ar = this.ready(a);
    this.el.classList.toggle('buffering', !vr || !ar);
    if (!ar) { if (!v.paused) v.pause(); start(a); return; }
    if (!vr) { if (!a.paused) a.pause(); start(v); return; }
    if (v.paused) start(v);
    if (a.paused) { a.currentTime = v.currentTime; start(a); return; }
    if (v.seeking || a.seeking) return;
    const drift = a.currentTime - v.currentTime;
    if (Math.abs(drift) > 0.35) a.currentTime = v.currentTime;
    else if (Math.abs(drift) > 0.04) a.playbackRate = this.speed * (drift > 0 ? 0.96 : 1.04);
    else if (a.playbackRate !== this.speed) a.playbackRate = this.speed;
  }
  syncUI() {
    const paused = !this.wantPlay;
    this.el.classList.toggle('paused', paused);
    const playButton = this.el.querySelector('[data-k="play"]');
    playButton.innerHTML = paused ? I.play : I.pause;
    playButton.setAttribute('aria-label', paused ? 'Play (k)' : 'Pause (k)');
    playButton.title = paused ? 'Play (k)' : 'Pause (k)';
    if (navigator.mediaSession) navigator.mediaSession.playbackState = paused ? 'paused' : 'playing';
    this.emit(paused ? 'pause' : 'play');
  }
  setRate(r) { this.speed = r; this.v.playbackRate = r; this.a.playbackRate = r; }
  applyVolume() {
    const target = this.mode === 'muxed' ? this.v : this.a;
    target.volume = this.volume; target.muted = this.muted;
    if (this.mode !== 'muxed') this.v.muted = true;
    this.ui.vol.value = this.muted ? 0 : this.volume;
    const percent = Math.round(Number(this.ui.vol.value) * 100);
    this.ui.volumeValue.textContent = `${percent}%`;
    this.ui.vol.setAttribute('aria-valuetext', `${percent}%`);
    this.el.querySelector('[data-k="mute"]').setAttribute('aria-label', this.muted ? 'Unmute (m)' : 'Mute (m)');
    this.el.querySelector('[data-k="mute"]').innerHTML = this.muted || this.volume === 0 ? I.mute : I.vol;
    store.set('volume', this.volume); store.set('muted', this.muted);
  }

  startSync() {
    this.stopSync();
    this.syncTimer = setInterval(() => this.info && this.reconcile(), 250);
  }
  stopSync() { clearInterval(this.syncTimer); }

  bind() {
    const v = this.v, a = this.a, el = this.el;
    const each = (evs, fn) => evs.split(' ').forEach((e) => { v.addEventListener(e, fn); a.addEventListener(e, fn); });
    each('waiting stalled canplay canplaythrough playing seeked', () => this.info && this.reconcile());
    document.addEventListener('visibilitychange', () => {
      if (this.mode !== 'split' || !this.info) return;
      if (!document.hidden) v.currentTime = a.currentTime;
      this.reconcile();
    });
    // The element that currently drives the clock: audio while backgrounded.
    const clock = () => (this.bg ? a : this.m);
    // Pauses from outside our controls (OS media keys, headphones unplugged, PiP window).
    each('pause', (e) => {
      if (e.target === clock() && this.wantPlay && this.mode !== 'split') { this.wantPlay = false; this.syncUI(); }
    });
    each('play', (e) => { if (e.target === clock() && !this.wantPlay && this.mode !== 'split') { this.wantPlay = true; this.syncUI(); } });
    each('waiting seeking', (e) => { if (e.target === this.m) el.classList.add('buffering'); });
    each('canplay playing seeked', () => { if (this.mode !== 'split' && this.m.readyState >= 3) el.classList.remove('buffering'); });
    each('timeupdate progress durationchange', (e) => { if (e.target === clock()) this.tick(); });
    each('ended', (e) => {
      if (e.target !== clock()) return;
      if (this.loop) { this.seek(0); this.play(); return; }
      this.wantPlay = false; this.syncUI(); this.reconcile();
      this.emit('ended');
    });
    each('error', (e) => {
      if (!e.target.getAttribute('src') || !this.info) return;
      this.flash('Playback error — retrying…');
      this.emit('error', e);
    });

    // Controls
    el.querySelector('.ctrl-row').addEventListener('click', (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (!k) return;
      e.stopPropagation();
      this.command(k);
    });
    v.addEventListener('click', () => { this.closeMenu() || this.toggle(); });
    this.ui.poster.addEventListener('click', () => { this.closeMenu() || this.toggle(); });
    v.addEventListener('dblclick', () => this.command('full'));
    this.ui.vol.addEventListener('input', () => { this.volume = Number(this.ui.vol.value); this.muted = this.volume === 0; this.applyVolume(); });
    this.ui.skip.addEventListener('click', () => { if (this.pendingSkip) { this.seek(this.pendingSkip.end); this.ui.skip.style.display = 'none'; } });

    // Seek bar
    const bar = this.ui.bar;
    const pos = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    this.ui.seek.addEventListener('input', () => { this.seek(Number(this.ui.seek.value)); this.tick(); });
    this.ui.seek.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      this.seek(this.time + (e.key === 'ArrowRight' ? 5 : -5));
      this.tick();
    });
    this.ui.seek.addEventListener('pointerdown', () => bar.classList.add('drag'));
    for (const event of ['pointerup', 'pointercancel', 'blur']) this.ui.seek.addEventListener(event, () => bar.classList.remove('drag'));
    bar.addEventListener('pointermove', (e) => this.showPreview(pos(e), e));
    bar.addEventListener('pointerleave', () => { this.ui.preview.style.display = 'none'; });

    // Auto-hide controls
    let idleT;
    const wake = () => { el.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => !this.menuEl && el.classList.add('idle'), 2500); };
    el.addEventListener('pointermove', wake);
    el.addEventListener('keydown', wake);

    document.addEventListener('fullscreenchange', () => {
      el.querySelector('[data-k="full"]').innerHTML = document.fullscreenElement ? I.exitfull : I.full;
      el.querySelector('[data-k="full"]').setAttribute('aria-label', document.fullscreenElement ? 'Exit full screen' : 'Full screen (f)');
    });
    document.addEventListener('keydown', (e) => this.key(e));
  }

  command(k) {
    switch (k) {
      case 'play': return this.toggle();
      case 'back': return this.nudge(-10);
      case 'forward': return this.nudge(10);
      case 'prev': return this.emit('prev');
      case 'next': return this.emit('next');
      case 'mute': this.muted = !this.muted; if (!this.muted && this.volume === 0) this.volume = 0.5; return this.applyVolume();
      case 'cc': return this.toggleCaptions();
      case 'settings': return this.openMenu();
      case 'miniplayer': return this.emit('miniplayer');
      case 'theater': return this.emit('theater');
      case 'pip':
        if (document.pictureInPictureElement) return document.exitPictureInPicture();
        if (this.mode === 'audio') return this.flash('PiP needs video — turn off audio-only');
        return this.v.requestPictureInPicture?.().catch((e) => this.flash(e.message));
      case 'full':
        return document.fullscreenElement ? document.exitFullscreen() : this.el.requestFullscreen?.();
    }
  }

  key(e) {
    if (!this.info || e.target.closest?.('input, textarea, select, button, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!this.el.isConnected || this.el.closest('[hidden]')) return;
    const k = e.key;
    const map = {
      ' ': () => this.toggle(), k: () => this.toggle(),
      j: () => this.nudge(-10), l: () => this.nudge(10),
      ArrowLeft: () => this.nudge(-5), ArrowRight: () => this.nudge(5),
      ArrowUp: () => this.changeVol(0.05), ArrowDown: () => this.changeVol(-0.05),
      m: () => this.command('mute'), f: () => this.command('full'), c: () => this.command('cc'),
      t: () => this.command('theater'), i: () => this.command('miniplayer'),
      '>': () => this.stepRate(1), '<': () => this.stepRate(-1),
      N: () => this.emit('next'), P: () => this.emit('prev'),
      ',': () => { this.pause(); this.seek(this.time - 1 / 30); }, '.': () => { this.pause(); this.seek(this.time + 1 / 30); },
      Home: () => this.seek(0), End: () => this.seek(this.duration - 1),
    };
    if (/^[0-9]$/.test(k) && !e.shiftKey) { e.preventDefault(); return this.seek((Number(k) / 10) * this.duration); }
    const fn = map[k];
    if (fn) { e.preventDefault(); fn(); }
  }
  nudge(s) { this.seek(this.time + s); this.flash(`${s > 0 ? '+' : ''}${s}s`); }
  changeVol(d) { this.volume = Math.max(0, Math.min(1, this.volume + d)); this.muted = false; this.applyVolume(); this.flash(`Volume ${Math.round(this.volume * 100)}%`); }
  stepRate(d) {
    const rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    const i = Math.max(0, Math.min(rates.length - 1, rates.indexOf(this.speed) + d));
    this.setRate(rates[i] ?? 1); this.flash(`${this.speed}×`);
  }

  flash(msg) {
    const f = this.ui.flash;
    f.textContent = msg; f.classList.add('show');
    clearTimeout(this.flashT); this.flashT = setTimeout(() => f.classList.remove('show'), 900);
  }

  tick() {
    const d = this.duration, t = this.time;
    if (!d || !isFinite(d)) { this.ui.seek.disabled = true; this.ui.time.textContent = this.info?.isLive ? '● LIVE' : fmtTime(t); return; }
    this.ui.seek.disabled = false;
    this.ui.seek.max = d;
    this.ui.seek.value = t;
    this.ui.seek.setAttribute('aria-valuetext', `${fmtTime(t)} of ${fmtTime(d)}`);
    const pct = (t / d) * 100;
    this.ui.play.style.width = pct + '%';
    this.ui.knob.style.left = pct + '%';
    const b = this.m.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && b.end(i) >= t) { this.ui.buf.style.width = (b.end(i) / d) * 100 + '%'; break; }
    this.ui.time.textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
    const ch = this.chapterAt(t);
    this.ui.chap.textContent = ch ? `• ${ch.title}` : '';
    this.checkSponsor(t);
    this.emit('time', t, d);
    if (!this.watchedReported && t > 5) { this.watchedReported = true; this.emit('watched'); }
    if (navigator.mediaSession?.setPositionState && isFinite(d)) {
      try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(t, d), playbackRate: this.speed }); } catch {}
    }
  }

  chapterAt(t) { return (this.info?.chapters || []).findLast((c) => c.start <= t); }

  checkSponsor(t) {
    const auto = new Set(window.SETTINGS?.sponsorblock || []);
    const seg = this.sb.find((s) => t >= s.start && t < s.end - 0.5);
    if (!seg) { this.ui.skip.style.display = 'none'; this.pendingSkip = null; return; }
    const key = seg.start + ':' + seg.end;
    if (auto.has(seg.category) && !this.skipped.has(key)) {
      this.skipped.add(key);
      this.seek(seg.end);
      toast(`Skipped ${SB_NAMES[seg.category] || seg.category}`);
    } else if (!auto.has(seg.category)) {
      this.pendingSkip = seg;
      this.ui.skip.textContent = `Skip ${SB_NAMES[seg.category] || seg.category} ⏭`;
      this.ui.skip.style.display = 'block';
    }
  }

  renderMarks() {
    const d = this.info?.duration;
    const m = this.ui.marks;
    m.innerHTML = '';
    if (!d) return;
    for (const s of this.sb || []) m.insertAdjacentHTML('beforeend', `<div class="bar-seg ${s.category}" style="left:${(s.start / d) * 100}%;width:${((s.end - s.start) / d) * 100}%" title="${SB_NAMES[s.category] || s.category}"></div>`);
    for (const c of (this.info.chapters || []).slice(1)) m.insertAdjacentHTML('beforeend', `<div class="bar-chap" style="left:${(c.start / d) * 100}%"></div>`);
  }

  drawHeat() {
    const h = this.info?.heatmap || [];
    const d = this.info?.duration;
    if (!h.length || !d) { this.ui.heat.setAttribute('d', ''); return; }
    let p = 'M0,100';
    for (const [s, val] of h) p += ` L${((s / d) * 1000).toFixed(1)},${(100 - val * 100).toFixed(1)}`;
    p += ' L1000,100 Z';
    this.ui.heat.setAttribute('d', p);
  }

  showPreview(frac, e) {
    const d = this.duration;
    if (!d) return;
    const t = frac * d;
    const pv = this.ui.preview;
    pv.style.display = 'block';
    const r = this.el.getBoundingClientRect();
    const sb = this.storyboard;
    const w = sb ? Math.min(sb.width, 200) : 0;
    const x = Math.max(w / 2 + 8, Math.min(r.width - w / 2 - 8, e.clientX - r.left));
    pv.style.left = x + 'px';
    this.ui.ptime.textContent = fmtTime(t);
    this.ui.pchap.textContent = this.chapterAt(t)?.title || '';
    if (sb) {
      let acc = 0, frag = sb.fragments[0], fragStart = 0;
      for (const f of sb.fragments) { if (t < acc + f.duration) { frag = f; fragStart = acc; break; } acc += f.duration; frag = f; fragStart = acc - f.duration; }
      const per = sb.rows * sb.columns;
      const idx = Math.min(per - 1, Math.floor(((t - fragStart) / frag.duration) * per));
      const scale = w / sb.width;
      const fr = this.ui.frame;
      fr.style.width = w + 'px'; fr.style.height = sb.height * scale + 'px';
      fr.style.backgroundImage = `url("${frag.url}")`;
      fr.style.backgroundSize = `${sb.columns * w}px ${sb.rows * sb.height * scale}px`;
      fr.style.backgroundPosition = `-${(idx % sb.columns) * w}px -${Math.floor(idx / sb.columns) * sb.height * scale}px`;
    } else this.ui.frame.style.width = '0';
  }

  // Captions
  tracks() { return [...this.v.textTracks]; }
  restoreCaptions() {
    const want = store.get('captions', null);
    setTimeout(() => {
      const ts = this.tracks();
      ts.forEach((t) => (t.mode = 'disabled'));
      if (!want) return;
      const t = ts.find((t) => t.language === want && !/auto/.test(t.label)) || ts.find((t) => t.language === want);
      if (t) t.mode = 'showing';
    }, 50);
  }
  toggleCaptions() {
    const ts = this.tracks();
    const on = ts.find((t) => t.mode === 'showing');
    ts.forEach((t) => (t.mode = 'disabled'));
    if (on) { store.set('captions', null); this.flash('Subtitles off'); return; }
    const lang = navigator.language.slice(0, 2);
    const t = ts.find((t) => t.language.startsWith(lang) && !/auto/.test(t.label)) || ts.find((t) => t.language.startsWith(lang)) || ts[0];
    if (!t) return this.flash('No subtitles');
    t.mode = 'showing'; store.set('captions', t.language); this.flash(`Subtitles: ${t.label}`);
  }

  // Settings menu
  closeMenu() { if (!this.menuEl) return false; this.menuEl.remove(); this.menuEl = null; return true; }
  openMenu(page = 'root') {
    this.closeMenu();
    const m = document.createElement('div');
    m.className = 'menu';
    const item = (label, val, fn, sel) => { const d = document.createElement('button'); d.type = 'button'; d.disabled = !fn; d.className = 'menu-item' + (sel ? ' sel' : ''); d.innerHTML = `<span>${label}</span><span class="val">${val ?? ''}</span>`; d.onclick = (e) => { e.stopPropagation(); fn?.(); }; m.appendChild(d); };
    const head = (label) => { const d = document.createElement('div'); d.className = 'menu-head'; d.textContent = '‹ ' + label; d.onclick = (e) => { e.stopPropagation(); this.openMenu(); }; m.appendChild(d); };
    const f = this.info?.formats || { video: [], audio: [] };
    if (page === 'root') {
      if (!this.local && this.mode !== 'muxed') item('Quality', this.audioOnly ? 'Audio only' : `${this.videoFmt?.height}p${this.videoFmt?.fps > 30 ? this.videoFmt.fps : ''}${this.videoFmt?.note.includes('Premium') ? ' Premium' : ''}`, () => this.openMenu('quality'));
      item('Playback speed', this.speed === 1 ? 'Normal' : this.speed + '×', () => this.openMenu('speed'));
      item('Subtitles', this.tracks().find((t) => t.mode === 'showing')?.label || 'Off', () => this.openMenu('cc'));
      if (f.audio?.length > 1 && new Set(f.audio.map((x) => x.lang)).size > 1) item('Audio track', this.audioFmt?.lang || 'Default', () => this.openMenu('audio'));
      item('Loop', this.loop ? 'On' : 'Off', () => { this.loop = !this.loop; this.openMenu(); });
      if (!this.local && this.mode !== 'muxed') item('Audio only (background)', this.audioOnly ? 'On' : 'Off', () => { this.setAudioOnly(!this.audioOnly); this.openMenu(); });
      item('Picture-in-picture', '', () => { this.closeMenu(); this.command('pip'); });
      item('Theater mode', '', () => { this.closeMenu(); this.command('theater'); });
      item('Miniplayer', '', () => { this.closeMenu(); this.command('miniplayer'); });
      item('Previous video', 'Shift+P', () => { this.closeMenu(); this.emit('prev'); });
      item('Next video', 'Shift+N', () => { this.closeMenu(); this.emit('next'); });
      item('Stats', '', () => this.openMenu('stats'));
    } else if (page === 'quality') {
      head('Quality');
      const heights = [...new Set(f.video.map((x) => x.height))].sort((a, b) => b - a);
      for (const h of heights) {
        const best = this.pickVideo(f.video, h);
        if (!best) continue;
        const label = `${h}p${best.fps > 30 ? best.fps : ''}${best.hdr ? ' HDR' : ''}`;
        item(label, (best.note.includes('Premium') ? 'Premium • ' : '') + best.vcodec.split('.')[0], () => { if (this.audioOnly) this.setAudioOnly(false); this.setQuality(best); this.closeMenu(); }, !this.audioOnly && this.videoFmt?.height === h);
      }
      item('Audio only', '', () => { this.setAudioOnly(true); this.closeMenu(); }, this.audioOnly);
    } else if (page === 'speed') {
      head('Playback speed');
      for (const r of [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]) item(r === 1 ? 'Normal' : r + '×', '', () => { this.setRate(r); this.closeMenu(); }, this.speed === r);
    } else if (page === 'cc') {
      head('Subtitles');
      item('Off', '', () => { this.tracks().forEach((t) => (t.mode = 'disabled')); store.set('captions', null); this.closeMenu(); });
      for (const t of this.tracks()) item(t.label, '', () => { this.tracks().forEach((x) => (x.mode = 'disabled')); t.mode = 'showing'; store.set('captions', t.language); this.closeMenu(); }, t.mode === 'showing');
    } else if (page === 'audio') {
      head('Audio track');
      const byLang = new Map();
      for (const x of f.audio) if (!byLang.has(x.lang) || byLang.get(x.lang).abr < x.abr) byLang.set(x.lang, x);
      for (const [lang, x] of byLang) item(lang || 'Default', x.note, () => { const t = this.time; this.audioFmt = x; this.a.src = `/api/stream/${this.info.id}/${x.id}`; this.a.currentTime = t; this.closeMenu(); }, this.audioFmt === x);
    } else if (page === 'stats') {
      head('Stats');
      const q = this.v.getVideoPlaybackQuality?.();
      item('Video', this.videoFmt ? `${this.videoFmt.id} • ${this.videoFmt.vcodec} • ${Math.round(this.videoFmt.tbr)}kbps` : this.mode);
      item('Audio', this.audioFmt ? `${this.audioFmt.id} • ${this.audioFmt.acodec} • ${Math.round(this.audioFmt.abr)}kbps` : '-');
      item('Resolution', `${this.v.videoWidth}×${this.v.videoHeight}`);
      item('Dropped frames', q ? `${q.droppedVideoFrames}/${q.totalVideoFrames}` : '-');
      item('A/V drift', this.mode === 'split' ? `${Math.round((this.a.currentTime - this.v.currentTime) * 1000)} ms` : '-');
    }
    this.el.appendChild(m);
    this.menuEl = m;
  }

  mediaSession() {
    if (!('mediaSession' in navigator) || !this.info) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: this.info.title,
      artist: this.info.channel,
      artwork: [{ src: this.info.thumbnail, sizes: '1280x720', type: 'image/jpeg' }],
    });
    const ms = navigator.mediaSession;
    const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch {} };
    set('play', () => this.play());
    set('pause', () => this.pause());
    set('seekbackward', (d) => this.seek(this.time - (d.seekOffset || 10)));
    set('seekforward', (d) => this.seek(this.time + (d.seekOffset || 10)));
    set('seekto', (d) => this.seek(d.seekTime));
    set('previoustrack', () => this.emit('prev'));
    set('nexttrack', () => this.emit('next'));
  }

  showEndcard(next, seconds, onGo, onCancel) {
    this.cancelEndcard?.();
    const e = this.ui.end;
    if (!next) return;
    let n = seconds;
    e.innerHTML = `<div><div class="muted">Up next in <b id="ec-n">${n}</b></div><img src="${next.thumb}" alt=""><h3>${next.title.replace(/</g, '&lt;')}</h3><div class="btn-row" style="justify-content:center"><button class="btn" id="ec-cancel">Cancel</button><button class="btn primary" id="ec-go">Play now</button></div></div>`;
    e.classList.add('show');
    const tm = setInterval(() => { n--; const el = e.querySelector('#ec-n'); if (el) el.textContent = n; if (n <= 0) { clearInterval(tm); e.classList.remove('show'); onGo(); } }, 1000);
    e.querySelector('#ec-go').onclick = () => { clearInterval(tm); e.classList.remove('show'); onGo(); };
    e.querySelector('#ec-cancel').onclick = () => { clearInterval(tm); e.classList.remove('show'); onCancel?.(); };
    this.cancelEndcard = () => { clearInterval(tm); e.classList.remove('show'); };
  }

  stop() {
    this.wantPlay = false;
    this.cancelEndcard?.();
    this.stopSync();
    this.pause();
    this.hls?.destroy(); this.hls = null;
    this.v.removeAttribute('src'); this.a.removeAttribute('src');
    this.v.load(); this.a.load();
    this.info = null;
  }
}
