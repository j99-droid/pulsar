import { api, esc, fmtTime, fmtNum, fmtDate, store, toast, linkify, debounce } from './util.js';
import { Player } from './player.js';
import { createMusic, MUSIC_PREFS } from './music.js';

const $ = (s, r = document) => r.querySelector(s);
const main = $('#main');
const player = new Player();
window.ytPlayer = player; // handy for debugging from devtools
let me = { signedIn: false };
window.SETTINGS = {};
let current = null; // info for the video loaded in the player
let queue = { id: null, title: '', items: [], index: -1, shuffle: false };
let manualQueue = store.get('queue', []);
let routeToken = 0;
let mode = 'video'; // 'video' | 'music' — which half of the app the sidebar and search serve
let sessionOwner = 'video'; // which player currently drives the OS media controls

const ICON = {
  like: '<svg viewBox="0 0 24 24"><path d="M7 11v9H4v-9zM7 11l4-8c1.5 0 2.5 1 2.5 2.5V9h5.5a2 2 0 0 1 2 2.3l-1.3 7A2 2 0 0 1 17.7 20H7"/></svg>',
  dislike: '<svg viewBox="0 0 24 24"><path d="M17 13V4h3v9zM17 13l-4 8c-1.5 0-2.5-1-2.5-2.5V15H5a2 2 0 0 1-2-2.3l1.3-7A2 2 0 0 1 6.3 4H17"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M14 5l7 7-7 7v-4c-6 0-9 2-11 5 1-6 4-10 11-11z"/></svg>',
  dl: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M4 6h12M4 12h12M4 18h8M18 14v8M14 18h8"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/></svg>',
  queue: '<svg viewBox="0 0 24 24"><path d="M3 6h13M3 12h13M3 18h8M17 15l5 3-5 3z"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z" fill="currentColor"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg>',
  audio: '<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
};

// ---------------- routing ----------------
function parseRoute() {
  const h = location.hash.slice(1) || '/';
  const [p, q] = h.split('?');
  return { path: p, parts: p.split('/').filter(Boolean), q: Object.fromEntries(new URLSearchParams(q || '')) };
}
export const go = (hash) => { location.hash = hash; };

async function route() {
  const r = parseRoute();
  const token = ++routeToken;
  closeDropdown();
  document.body.classList.remove('side-open');
  const isWatch = r.parts[0] === 'watch' || r.parts[0] === 'offline';
  document.body.classList.toggle('watching', isWatch);
  if (!isWatch && current) dockMini();
  // Downloads/settings keep whichever mode you came from.
  if (r.parts[0] === 'music') mode = 'music';
  else if (!['downloads', 'settings'].includes(r.parts[0])) mode = 'video';
  document.body.classList.toggle('mode-music', mode === 'music');
  $('#logo').href = mode === 'music' ? '#/music' : '#/';
  $('#logo-mode').textContent = mode === 'music' ? 'Music' : '';
  input.placeholder = mode === 'music' ? 'Search songs, albums, artists' : 'Search videos';
  for (const a of document.querySelectorAll('.sidebar a')) a.classList.toggle('active', a.getAttribute('href') === '#' + r.path || a.dataset.mode === mode);
  window.scrollTo(0, 0);
  const views = { '': viewHome, subscriptions: viewSubs, search: viewSearch, watch: viewWatch, offline: viewOffline, channel: viewChannel, playlist: viewPlaylist, library: viewLibrary, history: viewHistory, downloads: viewDownloads, settings: viewSettings, channels: viewChannels, music: (r, t) => music.route(r, t) };
  const fn = views[r.parts[0] || ''] || viewHome;
  try { await fn(r, token); }
  catch (e) { if (token === routeToken) main.innerHTML = `<div class="empty"><h2>Something went wrong</h2><p class="err">${esc(e.message)}</p></div>`; }
}
window.addEventListener('hashchange', route);

const loading = () => { main.innerHTML = '<div class="spinner"></div>'; };
const stale = (t) => t !== routeToken;

// ---------------- cards ----------------
function watchedPct(id) {
  const p = store.get('pos:' + id, null);
  return p && p.d ? Math.min(100, (p.t / p.d) * 100) : 0;
}

function card(it, { compact = false, now = false } = {}) {
  if (it.kind === 'channel') {
    return `<div class="card channel"><a class="thumb" href="#/channel/${esc(it.id)}"><img loading="lazy" src="${esc(it.thumb)}" alt=""></a>
      <div class="card-text" style="margin-top:12px"><a href="#/channel/${esc(it.id)}"><h3 class="card-title">${esc(it.title)}</h3></a><div class="card-meta">${esc(it.meta)}</div>${it.desc ? `<div class="desc-snippet">${esc(it.desc)}</div>` : ''}</div></div>`;
  }
  if (it.kind === 'playlist') {
    return `<div class="card playlist"><a class="thumb" href="#/playlist/${esc(it.id)}"><img loading="lazy" src="${esc(it.thumb)}" alt=""><span class="badge">${esc(it.count || 'Playlist')}</span></a>
      <div class="card-body"><div class="card-text"><a href="#/playlist/${esc(it.id)}"><h3 class="card-title">${esc(it.title)}</h3></a>
      <div class="card-meta">${it.channelId ? `<a href="#/channel/${esc(it.channelId)}">${esc(it.channel)}</a>` : esc(it.channel)}</div><div class="card-meta"><a href="#/playlist/${esc(it.id)}">View full playlist</a></div></div></div></div>`;
  }
  const href = `#/watch?v=${it.id}`;
  const pct = watchedPct(it.id);
  const badge = it.live ? '<span class="badge live">LIVE</span>' : it.upcoming ? '<span class="badge">UPCOMING</span>' : it.duration ? `<span class="badge">${esc(it.duration)}</span>` : '';
  if (it.kind === 'short') {
    return `<div class="card short" data-id="${it.id}"><a class="thumb" href="${href}"><img loading="lazy" src="${esc(it.thumb)}" alt=""></a><div class="card-text" style="margin-top:8px"><h3 class="card-title">${esc(it.title)}</h3><div class="card-meta">${esc(it.meta)}</div></div></div>`;
  }
  return `<div class="card video${now ? ' now' : ''}" data-id="${it.id}" data-item='${esc(JSON.stringify({ id: it.id, title: it.title, thumb: it.thumb, channel: it.channel, channelId: it.channelId, duration: it.duration, setVideoId: it.setVideoId }))}'>
    <a class="thumb" href="${href}"><img loading="lazy" src="${esc(it.thumb)}" alt="">${badge}${pct ? `<div class="prog"><i style="width:${pct}%"></i></div>` : ''}</a>
    <div class="card-body">
      ${!compact && it.channelThumb ? `<a href="#/channel/${esc(it.channelId)}"><img class="av" loading="lazy" src="${esc(it.channelThumb)}" alt=""></a>` : ''}
      <div class="card-text">
        <a href="${href}"><h3 class="card-title" title="${esc(it.title)}">${esc(it.title)}</h3></a>
        <div class="card-meta">${it.channelId ? `<a href="#/channel/${esc(it.channelId)}">${esc(it.channel)}</a>` : esc(it.channel)}${it.members ? ' • Members only' : ''}</div>
        <div class="card-meta">${esc(it.meta)}</div>
        ${it.desc && !compact ? `<div class="desc-snippet">${esc(it.desc)}</div>` : ''}
      </div>
      <button class="icon-btn card-menu" data-menu aria-label="More">${ICON.dots}</button>
    </div></div>`;
}

// Renders items into a grid, separating shorts into their own shelf.
function renderItems(items, { layout = 'grid' } = {}) {
  const shorts = items.filter((i) => i.kind === 'short');
  const rest = items.filter((i) => i.kind !== 'short');
  let html = `<div class="${layout}">${rest.map((i) => card(i)).join('')}</div>`;
  if (shorts.length) html += `<div class="shelf-title">Shorts</div><div class="shorts-row">${shorts.map((i) => card(i)).join('')}</div>`;
  return html;
}

// Infinite scroll: appends pages to `container` while the sentinel is visible.
function infinite(container, next, { layout = 'grid', render } = {}) {
  if (!next) return;
  const sentinel = document.createElement('div');
  sentinel.className = 'sentinel';
  container.after(sentinel);
  let busy = false;
  const io = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting || busy || !next) return;
    if (!sentinel.isConnected) return io.disconnect();
    busy = true;
    sentinel.innerHTML = '<div class="spinner"></div>';
    try {
      const page = await api(`/api/more/${next}`);
      next = page.next;
      if (render) render(page.items);
      else container.insertAdjacentHTML('beforeend', page.items.filter((i) => i.kind !== 'short').map((i) => card(i)).join(''));
    } catch (err) { next = null; sentinel.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
    if (!next) { io.disconnect(); if (!sentinel.querySelector('.muted')) sentinel.remove(); } else sentinel.innerHTML = '';
    busy = false;
  }, { rootMargin: '800px' });
  io.observe(sentinel);
}

function signinPrompt(what) {
  return `<div class="empty"><h2>Sign in to see ${what}</h2><p>Connect your YouTube account (Premium included) from Settings.</p><a class="btn primary" href="#/settings">Open settings</a></div>`;
}

// ---------------- views ----------------
async function viewHome(r, t) {
  loading();
  const chip = r.q.chip || '';
  const data = await api(`/api/feed/home${chip ? '?chip=' + encodeURIComponent(chip) : ''}`);
  if (stale(t)) return;
  if (!data.items.length) {
    main.innerHTML = me.signedIn ? '<div class="empty"><h2>Your home feed is empty</h2><p>Watch history may be paused on your account. Try searching.</p></div>' : signinPrompt('your recommendations');
    return;
  }
  const topics = [...new Set(data.chips || [])];
  const selected = data.selected || topics[0] || '';
  if (data.filterError) toast(data.filterError, 4000);
  main.innerHTML = `<div class="home-page"><header class="home-heading"><h1>For you</h1><a class="link-btn" href="#/subscriptions">Your subscriptions →</a></header>
    <nav class="home-topics" aria-label="Video categories">${topics.slice(0, 5).map(c => `<a class="chip ${c === selected ? 'on' : ''}" ${c === selected ? 'aria-current="page"' : ''} href="#/?chip=${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}
    ${topics.length > 5 ? `<select id="home-topic" aria-label="All video categories"><option value="">More topics</option>${topics.slice(5).map(c => `<option value="${esc(c)}" ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}</nav>
    <div id="home-videos" class="home-grid"></div>
    <div class="home-more"><button class="btn" id="home-more">Show more videos</button><p class="muted small" id="home-status" role="status"></p></div>
    <div id="home-shelves"></div></div>`;
  $('#home-topic')?.addEventListener('change', e => { if (e.target.value) go('#/?chip=' + encodeURIComponent(e.target.value)); });
  const grid = $('#home-videos'), more = $('#home-more'), status = $('#home-status');
  let pending = [], live = [], shorts = [], next = data.next;
  const seen = new Set();
  const add = items => {
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      if (item.kind === 'short') shorts.push(item);
      else if (item.live) live.push(item);
      else if (item.kind === 'video') pending.push(item);
    }
  };
  const shelves = () => {
    $('#home-shelves').innerHTML = [[live, 'Live now', 'home-grid', 3], [shorts, 'Shorts', 'shorts-row', 4]].filter(([items]) => items.length).map(([items, title, layout, limit]) => `<details class="home-shelf"><summary>${title}<span class="muted small">${Math.min(items.length, limit)} picks</span></summary><div class="${layout}">${items.slice(0, limit).map(i => card(i)).join('')}</div></details>`).join('');
  };
  const show = () => {
    grid.insertAdjacentHTML('beforeend', pending.splice(0, 6).map(i => card(i)).join(''));
    more.hidden = !pending.length && !next;
    shelves();
  };
  add(data.items);
  show();
  more.onclick = async () => {
    more.disabled = true;
    status.textContent = '';
    try {
      if (!pending.length && next) {
        const page = await api('/api/more/' + next);
        if (stale(t)) return;
        next = page.next;
        add(page.items);
      }
      show();
      if (!grid.children.length) status.textContent = 'Browse the live videos and Shorts below, or choose another category.';
    } catch (e) { status.textContent = e.message; }
    finally { more.disabled = false; }
  };
}

async function viewSubs(r, t) {
  loading();
  if (!me.signedIn) { main.innerHTML = signinPrompt('your subscriptions'); return; }
  const data = await api('/api/feed/subscriptions');
  if (stale(t)) return;
  main.innerHTML = `<div class="btn-row" style="justify-content:space-between;margin-bottom:16px"><h1 class="page-title" style="margin:0">Latest</h1><a class="btn" href="#/channels">Manage</a></div>` + renderItems(data.items);
  infinite($('.grid', main), data.next);
}

async function viewChannels(r, t) {
  loading();
  const data = await api('/api/feed/channels');
  if (stale(t)) return;
  main.innerHTML = `<h1 class="page-title">All subscriptions</h1>` + renderItems(data.items, { layout: 'list' });
  infinite($('.list', main), data.next);
}

async function viewHistory(r, t) {
  loading();
  if (!me.signedIn) { main.innerHTML = signinPrompt('your watch history'); return; }
  const data = await api('/api/feed/history');
  if (stale(t)) return;
  main.innerHTML = `<h1 class="page-title">Watch history</h1>` + renderItems(data.items, { layout: 'list' });
  infinite($('.list', main), data.next);
}

async function viewLibrary(r, t) {
  loading();
  if (!me.signedIn) { main.innerHTML = signinPrompt('your library'); return; }
  const data = await api('/api/feed/playlists');
  if (stale(t)) return;
  const fixed = [
    { kind: 'playlist', id: 'WL', title: 'Watch later', thumb: '', count: '' },
    { kind: 'playlist', id: 'LL', title: 'Liked videos', thumb: '', count: '' },
  ];
  main.innerHTML = `<div class="btn-row" style="justify-content:space-between;margin-bottom:16px"><h1 class="page-title" style="margin:0">Playlists</h1><button class="btn" id="new-pl">+ New playlist</button></div>
    <div class="grid">${[...fixed.filter((f) => !data.items.some((i) => i.id === f.id)), ...data.items].map((i) => card(i)).join('')}</div>`;
  infinite($('.grid', main), data.next);
  $('#new-pl').onclick = () => newPlaylistModal();
}

async function viewSearch(r, t) {
  const q = r.q.q || '';
  $('#search-input').value = q;
  loading();
  const f = { type: r.q.type || 'all', upload_date: r.q.upload_date || 'all', duration: r.q.duration || 'all', prioritize: r.q.prioritize || '', features: r.q.features || '' };
  const params = new URLSearchParams({ q, ...f });
  const data = await api('/api/search?' + params);
  if (stale(t)) return;
  const sel = (name, opts) => `<select data-f="${name}">${opts.map(([v, l]) => `<option value="${v}" ${f[name] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  main.innerHTML = `<div class="btn-row" style="margin-bottom:16px">
      ${sel('type', [['all', 'All types'], ['video', 'Videos'], ['shorts', 'Shorts'], ['channel', 'Channels'], ['playlist', 'Playlists'], ['movie', 'Movies']])}
      ${sel('upload_date', [['all', 'Any time'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year']])}
      ${sel('duration', [['all', 'Any length'], ['under_three_mins', 'Under 3 min'], ['three_to_twenty_mins', '3–20 min'], ['over_twenty_mins', 'Over 20 min']])}
      ${sel('prioritize', [['', 'Relevance'], ['popularity', 'Popularity']])}
      ${sel('features', [['', 'Any feature'], ['live', 'Live'], ['4k', '4K'], ['hd', 'HD'], ['subtitles', 'Subtitles/CC'], ['creative_commons', 'Creative Commons'], ['360', '360°'], ['hdr', 'HDR']])}
    </div>
    ${data.refinements?.length ? `<div class="chips">${data.refinements.slice(0, 12).map((x) => `<a class="chip" href="#/search?q=${encodeURIComponent(x)}">${esc(x)}</a>`).join('')}</div>` : ''}
    ${data.items.length ? renderItems(data.items, { layout: 'list' }) : '<div class="empty"><h2>No results</h2></div>'}`;
  for (const s of main.querySelectorAll('select[data-f]')) s.onchange = () => {
    const p = new URLSearchParams({ q });
    for (const x of main.querySelectorAll('select[data-f]')) if (x.value && x.value !== 'all') p.set(x.dataset.f, x.value);
    go('#/search?' + p);
  };
  const list = $('.list', main);
  if (list) infinite(list, data.next);
}

async function viewChannel(r, t) {
  const id = decodeURIComponent(r.parts[1] || '');
  const tab = r.q.tab || 'videos';
  loading();
  const qs = new URLSearchParams({ tab });
  if (r.q.q) qs.set('q', r.q.q);
  if (r.q.sort) qs.set('sort', r.q.sort);
  const ch = await api(`/api/channel/${encodeURIComponent(id)}?${qs}`);
  if (stale(t)) return;
  const tabs = [['videos', 'Videos'], ['shorts', 'Shorts'], ['live', 'Live'], ['playlists', 'Playlists'], ['podcasts', 'Podcasts']].filter(([k]) => ch.tabs[k]);
  const items = ch.items;
  main.innerHTML = `
    ${ch.banner ? `<div class="ch-banner" style="background-image:url('${esc(ch.banner)}')"></div>` : ''}
    <div class="ch-head"><img src="${esc(ch.avatar)}" alt=""><div><h1>${esc(ch.title)}</h1><div class="muted">${ch.meta.map(esc).join('<br>')}</div><div class="ch-desc">${esc(ch.description)}</div>
      <div class="btn-row">${subscribeBtn(ch.id, ch.subscribed)}<button class="btn" data-dl-channel>${ICON.dl} Download all</button></div></div></div>
    <div class="tabs">${tabs.map(([k, l]) => `<a class="tab ${k === tab && !r.q.q ? 'on' : ''}" href="#/channel/${encodeURIComponent(id)}?tab=${k}">${l}</a>`).join('')}
      <form id="ch-search"><input placeholder="Search channel" value="${esc(r.q.q || '')}"></form></div>
    ${ch.sorts?.length ? `<div class="chips">${ch.sorts.map((s) => `<a class="chip ${r.q.sort === s ? 'on' : ''}" href="#/channel/${encodeURIComponent(id)}?tab=${tab}&sort=${encodeURIComponent(s)}">${esc(s)}</a>`).join('')}</div>` : ''}
    ${tab === 'shorts' && !r.q.q ? `<div class="grid shorts-grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr))">${items.map((i) => card(i)).join('')}</div>` : items.length ? `<div class="grid">${items.map((i) => card(i)).join('')}</div>` : '<div class="empty">Nothing here</div>'}`;
  $('#ch-search').onsubmit = (e) => { e.preventDefault(); go(`#/channel/${encodeURIComponent(id)}?q=${encodeURIComponent(e.target.querySelector('input').value)}`); };
  $('[data-dl-channel]').onclick = () => startDownload({ id: ch.id.replace(/^UC/, 'UU'), title: `${ch.title} — uploads`, thumb: ch.avatar, channel: ch.title }, 'video');
  const grid = $('.grid', main);
  if (grid) infinite(grid, ch.next, { render: (its) => grid.insertAdjacentHTML('beforeend', its.map((i) => card(i)).join('')) });
}

async function viewPlaylist(r, t) {
  const id = r.parts[1];
  loading();
  if (['WL', 'LL'].includes(id) && !me.signedIn) { main.innerHTML = signinPrompt('this playlist'); return; }
  const pl = await api(`/api/playlist/${id}`);
  if (stale(t)) return;
  const mine = ['WL', 'LL'].includes(id) || (me.signedIn && pl.author && (pl.author === me.name || pl.author === me.handle));
  const rows = (items, start) => items.filter((i) => i.kind === 'video').map((it, k) => `
    <div class="pl-row card video" data-id="${it.id}" data-item='${esc(JSON.stringify({ id: it.id, title: it.title, thumb: it.thumb, channel: it.channel, channelId: it.channelId, setVideoId: it.setVideoId }))}'>
      <span class="idx">${start + k + 1}</span>
      <a class="thumb" href="#/watch?v=${it.id}&list=${id}"><img loading="lazy" src="${esc(it.thumb)}" alt="">${it.duration ? `<span class="badge">${esc(it.duration)}</span>` : ''}${watchedPct(it.id) ? `<div class="prog"><i style="width:${watchedPct(it.id)}%"></i></div>` : ''}</a>
      <div class="card-text"><a href="#/watch?v=${it.id}&list=${id}"><h3 class="card-title">${esc(it.title)}</h3></a><div class="card-meta">${it.channelId ? `<a href="#/channel/${it.channelId}">${esc(it.channel)}</a>` : esc(it.channel)} ${it.meta ? '• ' + esc(it.meta) : ''}</div></div>
      ${mine ? `<button class="icon-btn" data-remove title="Remove from playlist">${ICON.trash}</button>` : ''}
      <button class="icon-btn" data-menu>${ICON.dots}</button>
    </div>`).join('');
  const first = pl.items.find((i) => i.kind === 'video');
  main.innerHTML = `<div class="pl">
    <div class="pl-head">${pl.thumb || first ? `<img src="${esc(pl.thumb || first?.thumb)}" alt="">` : ''}<h1>${esc(pl.title || { WL: 'Watch later', LL: 'Liked videos' }[id] || 'Playlist')}</h1>
      <div class="muted">${pl.authorId ? `<a href="#/channel/${pl.authorId}"><b>${esc(pl.author)}</b></a>` : esc(pl.author)}</div>
      <div class="muted small">${[pl.total, pl.views, pl.updated, pl.privacy].filter(Boolean).map(esc).join(' • ')}</div>
      <p class="muted">${esc(pl.description)}</p>
      <div class="btn-row">
        ${first ? `<a class="btn primary" href="#/watch?v=${first.id}&list=${id}">${ICON.play} Play all</a><button class="btn" id="pl-shuffle">${ICON.shuffle} Shuffle</button>` : ''}
        <button class="btn" id="pl-dl" title="Download playlist">${ICON.dl}</button>
        ${!['WL', 'LL'].includes(id) && me.signedIn && !mine ? `<button class="btn" id="pl-save">Save</button>` : ''}
        ${mine && !['WL', 'LL'].includes(id) ? `<button class="btn" id="pl-del">${ICON.trash}</button>` : ''}
      </div></div>
    <div id="pl-list">${rows(pl.items, 0)}</div></div>`;
  let count = pl.items.length;
  const list = $('#pl-list');
  infinite(list, pl.next, { render: (its) => { list.insertAdjacentHTML('beforeend', rows(its, count)); count += its.length; } });
  $('#pl-shuffle')?.addEventListener('click', () => { queue.shuffle = true; const rnd = pl.items.filter((i) => i.kind === 'video'); go(`#/watch?v=${rnd[Math.floor(Math.random() * rnd.length)].id}&list=${id}&shuffle=1`); });
  $('#pl-dl').onclick = () => startDownload({ id, title: pl.title, thumb: pl.thumb || first?.thumb, channel: pl.author }, 'video');
  $('#pl-save')?.addEventListener('click', async () => { await api(`/api/playlist/${id}/add`, { method: 'POST', body: {} }).catch(() => {}); toast('Saved to library'); });
  $('#pl-del')?.addEventListener('click', async () => { if (!confirm('Delete this playlist?')) return; await api(`/api/playlist/${id}`, { method: 'DELETE' }); toast('Playlist deleted'); go('#/library'); });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const row = b.closest('.pl-row');
    await api(`/api/playlist/${id}/remove`, { method: 'POST', body: { videoId: row.dataset.id } });
    row.remove();
    toast('Removed');
  });
}

// ---------------- watch ----------------
async function loadQueue(listId) {
  if (queue.id === listId) return;
  const pl = await api(`/api/playlist/${listId}`);
  queue = { id: listId, title: pl.title || { WL: 'Watch later', LL: 'Liked videos' }[listId] || 'Playlist', author: pl.author, items: pl.items.filter((i) => i.kind === 'video'), index: -1, shuffle: false };
  // Pull the rest of the playlist in the background so next/prev work across pages.
  let next = pl.next;
  while (next && queue.id === listId && queue.items.length < 1000) {
    const page = await api(`/api/more/${next}`).catch(() => null);
    if (!page) break;
    queue.items.push(...page.items.filter((i) => i.kind === 'video'));
    next = page.next;
    renderQueuePanel();
  }
}

async function viewWatch(r, t) {
  const id = r.q.v;
  if (!id) return go('#/');
  if (r.q.list) loadQueue(r.q.list).then(() => { queue.index = queue.items.findIndex((i) => i.id === id); if (r.q.shuffle) queue.shuffle = true; renderQueuePanel(); });
  else if (queue.id) queue = { id: null, items: [], index: -1 };

  main.innerHTML = `<div class="watch"><div class="watch-main"><div class="player-spacer"></div><div class="player-slot" id="slot"></div><div id="watch-info"><div class="spinner"></div></div><div id="queue-panel" hidden></div><div id="comments"></div></div></div>`;
  $('#mini').hidden = true;
  $('#slot').appendChild(player.el);

  let info = current?.id === id ? current : null;
  if (!info) {
    player.stop();
    info = await api(`/api/video/${id}`);
    if (stale(t)) return;
    if (!info.formats.video.length && !info.formats.muxed.length && !info.hls) {
      $('#watch-info').innerHTML = `<div class="empty"><h2>This video can't be played</h2><p class="err">${esc(info.error || 'No playable formats')}</p></div>`;
    }
    current = info;
    const saved = store.get('pos:' + id, null);
    const start = r.q.t ? Number(String(r.q.t).replace(/s$/, '')) : saved && saved.t < saved.d - 15 && !info.isLive ? saved.t : 0;
    if (info.formats.video.length || info.formats.muxed.length || info.hls) player.load(info, { start });
  }
  renderWatchInfo(info);
  renderQueuePanel();
  loadComments(id);
}

function subscribeBtn(channelId, subscribed) {
  return `<span class="btn-row" data-sub="${esc(channelId)}">${subscribed
    ? `<button class="btn" data-unsub>Subscribed</button><button class="btn" data-bell title="Notifications">${ICON.bell}</button>`
    : `<button class="btn primary" data-dosub>Subscribe</button>`}</span>`;
}

function renderWatchInfo(info) {
  const box = $('#watch-info');
  if (!box) return;
  const dislikes = info._dislikes;
  box.innerHTML = `
    <h1>${esc(info.title)}</h1>
    <div class="owner">
      <div class="owner-l"><a href="#/channel/${esc(info.channelId)}">${info.channelThumb ? `<img src="${esc(info.channelThumb)}" alt="">` : ''}</a>
        <div><a class="owner-name" href="#/channel/${esc(info.channelId)}">${esc(info.channel)}${info.channelVerified ? ' ✓' : ''}</a><div class="muted small">${esc(info.subscribers)}</div></div>
        ${subscribeBtn(info.channelId, info.subscribed)}</div>
      <div class="btn-row">
        <span class="seg"><button class="btn ${info.likeStatus === 'LIKE' ? 'on' : ''}" data-rate="like">${ICON.like} ${fmtNum(info.likes) || ''}</button><button class="btn ${info.likeStatus === 'DISLIKE' ? 'on' : ''}" data-rate="dislike">${ICON.dislike} ${dislikes != null ? fmtNum(dislikes) : ''}</button></span>
        <button class="btn" data-share>${ICON.share} Share</button>
        <details class="watch-more"><summary class="btn" aria-label="More video actions">${ICON.dots}</summary><div class="watch-more-items"><button class="btn" data-dlmenu>${ICON.dl} Download</button><button class="btn" data-save>${ICON.save} Save</button></div></details>
      </div>
    </div>
    <details class="desc" id="desc"><summary>About this video <span class="muted">${fmtNum(info.views)} views · ${esc(info.published)}</span></summary><div class="desc-body">
      <b>${fmtNum(info.views)} views • ${esc(info.published)}${info.uploadDate ? ` (${fmtDate(info.uploadDate)})` : ''}</b>${info.category ? ` <span class="muted">• ${esc(info.category)}</span>` : ''}
      <div class="desc-text">${linkify(info.description, info.id)}</div>
      ${info.tags?.length ? `<div class="muted small" style="margin-top:8px">${info.tags.slice(0, 15).map((x) => `<a href="#/search?q=${encodeURIComponent(x)}">#${esc(x.replace(/\s+/g, ''))}</a>`).join(' ')}</div>` : ''}
    ${info.chapters?.length ? `<div class="chapters">${info.chapters.map((c) => `<div class="chapter" data-seek="${c.start}"><b>${fmtTime(c.start)}</b>${esc(c.title)}</div>`).join('')}</div>` : ''}</div></details>`;
  if (info._dislikes === undefined) {
    info._dislikes = null;
    api(`/api/dislikes/${info.id}`).then((d) => { info._dislikes = d.dislikes ?? null; if (current === info && d.dislikes != null) { const b = box.querySelector('[data-rate="dislike"]'); if (b) b.innerHTML = `${ICON.dislike} ${fmtNum(d.dislikes)}`; } }).catch(() => {});
  }
}

function renderQueuePanel() {
  const el = $('#queue-panel');
  if (!el) return;
  const items = queue.id ? queue.items : manualQueue;
  el.hidden = !items.length;
  if (!items.length) { el.innerHTML = ''; return; }
  const idx = queue.id ? queue.index : -1;
  el.innerHTML = `<details class="watch-queue"><summary>${esc(queue.id ? queue.title : 'Your queue')} <span class="muted small">${items.length} videos</span></summary><div class="queue"><div class="queue-head"><h3>${esc(queue.id ? queue.title : 'Queue')}</h3><div class="muted small">${queue.id ? `${esc(queue.author || '')} — ${idx + 1}/${items.length}` : `${items.length} videos`}
    ${queue.id ? `<button class="link-btn" id="q-shuffle">${queue.shuffle ? 'Shuffle on' : 'Shuffle off'}</button>` : `<button class="link-btn" id="q-clear">Clear</button>`}</div></div>
    <div class="queue-list compact">${items.map((i, k) => card(i, { compact: true, now: k === idx || i.id === current?.id }).replace('href="#/watch?v=' + i.id + '"', `href="#/watch?v=${i.id}${queue.id ? '&list=' + queue.id : ''}"`)).join('')}</div></div></details>`;
  $('#q-shuffle')?.addEventListener('click', () => { queue.shuffle = !queue.shuffle; renderQueuePanel(); });
  $('#q-clear')?.addEventListener('click', () => { manualQueue = []; store.set('queue', manualQueue); renderQueuePanel(); });

}

function nextItem() {
  if (queue.id && queue.items.length) {
    if (queue.shuffle) return { ...queue.items[Math.floor(Math.random() * queue.items.length)], list: queue.id };
    if (queue.index + 1 < queue.items.length) return { ...queue.items[queue.index + 1], list: queue.id };
    return null;
  }
  if (manualQueue.length) return manualQueue[0];
  if (!SETTINGS.autoplay || !current?.nextId) return null;
  return current.related.find((r) => r.id === current.nextId) || { id: current.nextId, title: '', thumb: `https://i.ytimg.com/vi/${current.nextId}/mqdefault.jpg` };
}

function playItem(it) {
  if (!it) return;
  if (!queue.id && manualQueue[0]?.id === it.id) { manualQueue.shift(); store.set('queue', manualQueue); }
  current = null;
  const hash = `#/watch?v=${it.id}${it.list ? '&list=' + it.list + (queue.shuffle ? '&shuffle=1' : '') : ''}`;
  if (document.body.classList.contains('watching')) go(hash);
  else loadInMini(it);
}

// Continues playback in the mini-player without leaving the current page.
async function loadInMini(it) {
  const info = await api(`/api/video/${it.id}`);
  current = info;
  if (queue.id) queue.index = queue.items.findIndex((x) => x.id === it.id);
  player.load(info, { start: 0 });
  dockMini();
}

player.on('ended', () => {
  if (!current) return;
  store.set('pos:' + current.id, { t: current.duration, d: current.duration });
  const n = nextItem();
  if (!n) return;
  if (queue.id || manualQueue.length) playItem(n);
  else player.showEndcard(n, 5, () => playItem(n));
});
player.on('next', () => playItem(nextItem()));
player.on('prev', () => {
  if (player.time > 3) return player.seek(0);
  if (queue.id && queue.index > 0) playItem({ ...queue.items[queue.index - 1], list: queue.id });
  else history.back();
});
let lastSave = 0;
player.on('time', (t, d) => {
  if (!current || current.isLive || d < 60 || Date.now() - lastSave < 4000) return;
  lastSave = Date.now();
  store.set('pos:' + current.id, { t, d });
});
player.on('watched', () => { if (me.signedIn && current && !current.localFile) api(`/api/watched/${current.id}`, { method: 'POST' }).catch(() => {}); });
player.on('theater', () => { document.body.classList.toggle('theater'); store.set('theater', document.body.classList.contains('theater')); });
player.on('miniplayer', () => { if (document.body.classList.contains('watching')) history.back(); else expandMini(); });
let retried = new Set();
player.on('error', async () => {
  if (!current || retried.has(current.id) || current.localFile) return;
  retried.add(current.id);
  const t = player.time;
  const info = await api(`/api/video/${current.id}?fresh=${Date.now()}`);
  current = info;
  player.load(info, { start: t });
});
if (store.get('theater', false)) document.body.classList.add('theater');

function dockMini() {
  if (!current) return;
  $('#mini-slot').appendChild(player.el);
  $('#mini-title').textContent = current.title;
  $('#mini-sub').textContent = current.channel;
  $('#mini').hidden = false;
}
function expandMini() {
  if (!current) return;
  go(`#/watch?v=${current.id}${queue.id ? '&list=' + queue.id : ''}&t=${Math.floor(player.time)}`);
}
$('#mini-expand').onclick = expandMini;
$('#mini-title').parentElement.onclick = expandMini;
$('#mini-close').onclick = () => { player.stop(); current = null; $('#mini').hidden = true; };

// ---------------- comments ----------------
let commentRequest = 0;
async function loadComments(id, sort = 'top') {
  const request = ++commentRequest;
  const box = $('#comments');
  if (!box) return;
  box.innerHTML = '<div class="spinner"></div>';
  try {
    const c = await api(`/api/comments/${id}?sort=${sort}`);
    if (current?.id !== id || request !== commentRequest || !box.isConnected) return;
    box.innerHTML = `<div class="comments"><header class="comments-heading"><h2>${esc(c.count || 'Comments')}</h2><select id="c-sort" aria-label="Sort comments"><option value="top">Top comments</option><option value="new" ${sort === 'new' ? 'selected' : ''}>Newest first</option></select></header>
      ${me.signedIn ? `<div class="comment-box">${me.photo ? `<img src="${esc(me.photo)}" style="width:40px;height:40px;border-radius:50%" alt="">` : ''}<textarea id="c-text" rows="2" aria-label="Your comment" placeholder="Join the conversation…"></textarea><button class="btn primary" id="c-post">Comment</button></div>` : ''}
      <div id="c-list">${c.items.map(commentHtml).join('')}</div></div>`;
    $('#c-sort').onchange = (e) => loadComments(id, e.target.value);
    $('#c-post')?.addEventListener('click', async () => {
      const text = $('#c-text').value.trim();
      if (!text) return;
      await api(`/api/comment/${id}`, { method: 'POST', body: { text } });
      $('#c-text').value = '';
      toast('Comment posted');
      $('#c-list').insertAdjacentHTML('afterbegin', commentHtml({ text, author: me.handle || me.name, authorThumb: me.photo, published: 'just now', likes: '', replies: 0 }));
    });
    const list = $('#c-list');
    infinite(list, c.next, { render: (its) => { if (list.isConnected && request === commentRequest) list.insertAdjacentHTML('beforeend', its.map(commentHtml).join('')); } });
  } catch (e) {
    if (!box.isConnected || request !== commentRequest) return;
    box.innerHTML = `<p class="muted">Comments unavailable: ${esc(e.message)}</p>`;
  }
}

function commentHtml(c) {
  return `<div class="comment" data-cid="${esc(c.id || '')}"><a href="#/channel/${esc(c.authorId)}"><img loading="lazy" src="${esc(c.authorThumb)}" alt=""></a><div class="comment-body">
    <div class="comment-author">${c.pinned ? '📌 ' : ''}<span class="${c.isOwner ? 'owner-tag' : ''}">${esc(c.author)}</span> <span class="comment-date">${esc(c.published)}</span></div>
    <div class="comment-text">${linkify(c.text)}</div>
    <div class="comment-actions">${ICON.like.replace('<svg', '<svg style="width:16px;height:16px"')} ${esc(c.likes)} ${c.hearted ? '❤️' : ''}</div>
    ${c.replies ? `<button class="link-btn" data-replies aria-expanded="false">View ${c.replies} repl${c.replies === 1 ? 'y' : 'ies'}</button><div class="replies" hidden></div>` : ''}
  </div></div>`;
}

document.addEventListener('click', async (e) => {
  const rb = e.target.closest('[data-replies]');
  if (!rb) return;
  const cid = rb.closest('.comment').dataset.cid;
  const box = rb.nextElementSibling;
  const expanded = rb.getAttribute('aria-expanded') === 'true';
  rb.dataset.label ||= rb.textContent;
  rb.setAttribute('aria-expanded', String(!expanded));
  rb.textContent = expanded ? rb.dataset.label : 'Hide replies';
  box.hidden = expanded;
  if (expanded || box.innerHTML) return;
  box.innerHTML = '<div class="spinner"></div>';
  const r = await api(`/api/replies/${cid}`).catch((err) => ({ items: [], error: err.message }));
  box.innerHTML = r.items.map(commentHtml).join('') || `<p class="muted">${esc(r.error || 'No replies')}</p>`;
  if (r.next) {
    const more = document.createElement('div');
    box.appendChild(more);
    infinite(more, r.next, { render: (its) => more.insertAdjacentHTML('beforeend', its.map(commentHtml).join('')) });
  }
});

// ---------------- global actions ----------------
document.addEventListener('click', async (e) => {
  const t = e.target;
  const seek = t.closest('[data-seek]');
  if (seek) { e.preventDefault(); player.seek(Number(seek.dataset.seek)); player.play(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }

  const sub = t.closest('[data-sub]');
  if (sub && t.closest('button')) {
    const cid = sub.dataset.sub;
    if (!me.signedIn) return toast('Sign in to subscribe');
    if (t.closest('[data-dosub]')) { await api(`/api/subscribe/${cid}`, { method: 'POST', body: { subscribe: true } }); sub.outerHTML = subscribeBtn(cid, true); toast('Subscribed'); if (current?.channelId === cid) current.subscribed = true; }
    else if (t.closest('[data-unsub]')) { if (!confirm('Unsubscribe?')) return; await api(`/api/subscribe/${cid}`, { method: 'POST', body: { subscribe: false } }); sub.outerHTML = subscribeBtn(cid, false); toast('Unsubscribed'); if (current?.channelId === cid) current.subscribed = false; }
    else if (t.closest('[data-bell]')) dropdown(t.closest('[data-bell]'), [
      ['All notifications', ICON.bell, () => api(`/api/subscribe/${cid}`, { method: 'POST', body: { subscribe: true, notifications: 'ALL' } }).then(() => toast('All notifications on'))],
      ['Personalized', ICON.bell, () => api(`/api/subscribe/${cid}`, { method: 'POST', body: { subscribe: true, notifications: 'PERSONALIZED' } }).then(() => toast('Personalized notifications'))],
      ['None', ICON.bell, () => api(`/api/subscribe/${cid}`, { method: 'POST', body: { subscribe: true, notifications: 'NONE' } }).then(() => toast('Notifications off'))],
    ]);
    return;
  }

  const rate = t.closest('[data-rate]');
  if (rate && current) {
    if (!me.signedIn) return toast('Sign in to rate videos');
    const want = rate.dataset.rate.toUpperCase();
    const next = current.likeStatus === want ? 'none' : rate.dataset.rate;
    await api(`/api/rate/${current.id}`, { method: 'POST', body: { rating: next } });
    if (current.likeStatus === 'LIKE') current.likes--;
    current.likeStatus = next === 'none' ? 'INDIFFERENT' : want;
    if (current.likeStatus === 'LIKE') current.likes++;
    renderWatchInfo(current);
    return;
  }
  if (t.closest('[data-share]') && current) {
    const url = `https://youtu.be/${current.id}${player.time > 5 ? '?t=' + Math.floor(player.time) : ''}`;
    dropdown(t.closest('[data-share]'), [
      ['Copy link', ICON.link, () => navigator.clipboard.writeText(`https://youtu.be/${current.id}`).then(() => toast('Link copied'))],
      [`Copy link at ${fmtTime(player.time)}`, ICON.clock, () => navigator.clipboard.writeText(url).then(() => toast('Link copied'))],
    ]);
    return;
  }
  if (t.closest('[data-dlmenu]') && current) {
    const heights = [...new Set(current.formats.video.map((f) => f.height))].sort((a, b) => b - a).slice(0, 6);
    dropdown(t.closest('[data-dlmenu]'), [
      ...heights.map((h) => [`Video ${h}p`, ICON.dl, () => startDownload(current, 'video', h)]),
      ['Audio (m4a)', ICON.audio, () => startDownload(current, 'audio')],
      ['Audio (mp3)', ICON.audio, () => startDownload(current, 'audio', null, 'mp3')],
    ]);
    return;
  }
  if (t.closest('[data-save]') && current) return saveModal(current.id);

  const menu = t.closest('[data-menu]');
  if (menu) {
    e.preventDefault();
    const it = JSON.parse(menu.closest('[data-item]').dataset.item);
    dropdown(menu, [
      ['Add to queue', ICON.queue, () => { manualQueue.push(it); store.set('queue', manualQueue); toast('Added to queue'); renderQueuePanel(); if (!current) playItem(manualQueue[0]); }],
      ['Play next', ICON.queue, () => { manualQueue.unshift(it); store.set('queue', manualQueue); toast('Playing next'); renderQueuePanel(); }],
      ['Save to Watch later', ICON.clock, () => me.signedIn ? api('/api/playlist/WL/add', { method: 'POST', body: { videoId: it.id } }).then(() => toast('Saved to Watch later')) : toast('Sign in first')],
      ['Save to playlist', ICON.save, () => saveModal(it.id)],
      ['Download video', ICON.dl, () => startDownload(it, 'video')],
      ['Download audio', ICON.audio, () => startDownload(it, 'audio')],
      ['Copy link', ICON.link, () => navigator.clipboard.writeText(`https://youtu.be/${it.id}`).then(() => toast('Link copied'))],
    ]);
  }
});

let dd = null;
function closeDropdown() { dd?.remove(); dd = null; }
function dropdown(anchor, items) {
  closeDropdown();
  dd = document.createElement('div');
  dd.className = 'dropdown';
  for (const [label, icon, fn] of items) {
    const b = document.createElement('button');
    b.innerHTML = `${icon}<span>${esc(label)}</span>`;
    b.onclick = (e) => { e.stopPropagation(); closeDropdown(); Promise.resolve(fn()).catch((err) => toast(err.message)); };
    dd.appendChild(b);
  }
  document.body.appendChild(dd);
  const r = anchor.getBoundingClientRect();
  const w = dd.offsetWidth, hgt = dd.offsetHeight;
  dd.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  dd.style.top = (r.bottom + hgt + 8 > innerHeight ? r.top - hgt - 4 : r.bottom + 4) + scrollY + 'px';
}
document.addEventListener('pointerdown', (e) => { if (dd && !dd.contains(e.target)) closeDropdown(); });

function modal(html) {
  $('#modal-card').innerHTML = html;
  $('#modal').hidden = false;
  return $('#modal-card');
}
const closeModal = () => { $('#modal').hidden = true; };
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

async function saveModal(videoId) {
  if (!me.signedIn) return toast('Sign in to save videos');
  const c = modal('<h3>Save to…</h3><div class="spinner"></div>');
  const data = await api('/api/feed/playlists');
  const lists = [{ id: 'WL', title: 'Watch later' }, ...data.items.filter((i) => i.kind === 'playlist' && i.id !== 'WL' && i.id !== 'LL')];
  c.innerHTML = `<h3>Save to…</h3>${lists.map((p) => `<label class="row"><input type="checkbox" data-pl="${esc(p.id)}"> ${esc(p.title)}</label>`).join('')}
    <hr><div class="btn-row"><input id="np-title" placeholder="New playlist name" style="flex:1"><select id="np-priv"><option>PRIVATE</option><option>UNLISTED</option><option>PUBLIC</option></select><button class="btn" id="np-go">Create</button></div>
    <div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="btn" id="m-close">Done</button></div>`;
  c.querySelectorAll('[data-pl]').forEach((cb) => cb.onchange = async () => {
    try {
      await api(`/api/playlist/${cb.dataset.pl}/${cb.checked ? 'add' : 'remove'}`, { method: 'POST', body: { videoId } });
      toast(cb.checked ? 'Added' : 'Removed');
    } catch (err) { toast(err.message); cb.checked = !cb.checked; }
  });
  $('#np-go').onclick = async () => {
    const title = $('#np-title').value.trim();
    if (!title) return;
    await api('/api/playlist', { method: 'POST', body: { title, videoIds: [videoId], privacy: $('#np-priv').value } });
    toast(`Created “${title}”`); closeModal();
  };
  $('#m-close').onclick = closeModal;
}

function newPlaylistModal() {
  const c = modal(`<h3>New playlist</h3><input id="np-title" placeholder="Title" style="width:100%"><div class="btn-row" style="margin-top:12px"><select id="np-priv"><option>PRIVATE</option><option>UNLISTED</option><option>PUBLIC</option></select><span style="flex:1"></span><button class="btn" id="m-close">Cancel</button><button class="btn primary" id="np-go">Create</button></div>`);
  $('#m-close').onclick = closeModal;
  $('#np-go').onclick = async () => {
    const title = $('#np-title').value.trim();
    if (!title) return;
    const r = await api('/api/playlist', { method: 'POST', body: { title, videoIds: [], privacy: $('#np-priv').value } });
    closeModal();
    toast('Playlist created');
    if (r.playlist_id) go(`#/playlist/${r.playlist_id}`); else route();
  };
  c.querySelector('input').focus();
}

async function startDownload(it, kind, quality, audioFormat) {
  await api('/api/downloads', { method: 'POST', body: { id: it.id, kind, quality: quality || SETTINGS.downloadQuality, audioFormat, title: it.title, thumb: it.thumb || it.thumbnail, channel: it.channel } });
  toast(`Downloading ${kind}… see Downloads`);
}

// ---------------- downloads ----------------
async function viewDownloads(r, t) {
  const render = async () => {
    const list = await api('/api/downloads');
    if (stale(t)) return false;
    main.innerHTML = `<h1 class="page-title">Downloads</h1>
      <form id="dl-url" class="btn-row" style="margin-bottom:20px"><input placeholder="Paste a YouTube video or playlist URL" style="flex:1;min-width:240px"><select><option value="video">Video</option><option value="audio">Audio</option></select><button class="btn primary">Download</button></form>
      ${list.length ? list.map((d) => `<div class="dl" data-key="${d.key}">${d.thumb ? `<img src="${esc(d.thumb)}" alt="">` : '<img alt="">'}
        <div class="card-text"><h3 class="card-title">${esc(d.title || d.id)}</h3><div class="card-meta">${esc(d.channel || '')} • ${d.kind}${d.quality && d.kind === 'video' ? ' ' + esc(d.quality) + (d.quality === 'best' ? '' : 'p') : ''}</div>
          ${d.status === 'downloading' ? `<div class="dl-bar"><i style="width:${d.progress}%"></i></div><div class="card-meta">${d.progress.toFixed(1)}% • ${esc(d.speed)} • ETA ${esc(d.eta)}</div>` : `<div class="card-meta ${d.status === 'failed' ? 'err' : ''}">${d.status === 'done' ? `Done — ${d.files.length} file${d.files.length === 1 ? '' : 's'}` : esc(d.status)}${d.error ? ': ' + esc(d.error) : ''}</div>`}
        </div>
        <div class="btn-row">${d.status === 'done' && d.files.length ? d.files.slice(0, 1).map((f) => `<a class="btn primary" href="#/offline?f=${encodeURIComponent(f)}&title=${encodeURIComponent(d.title || '')}&thumb=${encodeURIComponent(d.thumb || '')}">${ICON.play} Play</a><a class="btn" href="/files/${f.split('/').map(encodeURIComponent).join('/')}" download>Save file</a>`).join('') : ''}
          <button class="btn" data-del="${d.key}" title="${d.status === 'downloading' ? 'Cancel' : 'Remove'}">${ICON.trash}</button></div></div>`).join('') : '<div class="empty"><h2>No downloads yet</h2><p>Use the Download button on any video, playlist or channel.</p></div>'}`;
    $('#dl-url').onsubmit = async (e) => {
      e.preventDefault();
      const u = e.target.querySelector('input').value.trim();
      const m = u.match(/[?&]list=([\w-]+)/) || u.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/) || u.match(/^([\w-]{11})$/);
      if (!m) return toast('Unrecognized URL');
      await startDownload({ id: m[1], title: '' }, e.target.querySelector('select').value);
      render();
    };
    main.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      const files = confirm('Also delete the downloaded files from disk?');
      await api(`/api/downloads/${b.dataset.del}${files ? '?files=1' : ''}`, { method: 'DELETE' });
      render();
    });
    return list.some((d) => d.status === 'downloading');
  };
  const active = await render();
  if (active) {
    const tm = setInterval(async () => { if (stale(t) || !(await render())) clearInterval(tm); }, 1500);
  }
}

async function viewOffline(r) {
  const f = r.q.f;
  main.innerHTML = `<div class="watch"><div class="watch-main"><div class="player-spacer"></div><div class="player-slot" id="slot"></div><h1>${esc(r.q.title || f)}</h1><p class="muted">Playing offline from your downloads.</p></div><div class="watch-side"></div></div>`;
  $('#mini').hidden = true;
  $('#slot').appendChild(player.el);
  const local = '/files/' + f.split('/').map(encodeURIComponent).join('/');
  if (current?.localFile === local) return;
  player.stop();
  const idm = f.match(/\[([\w-]{11})\]\.\w+$/);
  current = { id: idm?.[1] || f, title: r.q.title || f, channel: 'Downloads', thumbnail: r.q.thumb || '', localFile: local, formats: { video: [], audio: [], muxed: [] }, subtitles: [], chapters: [], related: [], duration: 0 };
  player.load(current, { start: store.get('pos:' + current.id, { t: 0 }).t || 0 });
}

// ---------------- settings ----------------
async function signIn() {
  const c = modal(`<h3>Sign in to YouTube</h3>
    <p>Sign in with Google in the separate window. When YouTube opens, return here and connect your account.</p>
    <p class="muted small">Your password is entered on Google’s website. Pulsar saves the YouTube session on this computer.</p>
    <p id="signin-status" role="status" aria-live="polite">Opening sign-in window…</p>
    <div class="btn-row"><button class="btn" id="signin-close">Cancel</button><button class="btn" id="signin-open" disabled>Reopen window</button><button class="btn primary" id="signin-connect" disabled>Connect account</button></div>`);
  const status = $('#signin-status', c), open = $('#signin-open', c), connect = $('#signin-connect', c);
  $('#signin-close', c).onclick = closeModal;
  const launch = async () => {
    open.disabled = connect.disabled = true;
    status.className = '';
    status.textContent = 'Opening sign-in window…';
    try {
      await api('/api/auth/window', { method: 'POST', body: {} });
      status.textContent = 'Finish signing in in the browser window, then click Connect account.';
      connect.disabled = false;
    } catch (e) { status.className = 'err'; status.textContent = e.message; }
    finally { open.disabled = false; }
  };
  open.onclick = launch;
  connect.onclick = async () => {
    open.disabled = connect.disabled = true;
    status.className = '';
    status.textContent = 'Checking your YouTube session…';
    try {
      await api('/api/auth/window/complete', { method: 'POST', body: {} });
      await loadMe();
      closeModal();
      toast('Signed in to YouTube');
      route();
    } catch (e) { status.className = 'err'; status.textContent = e.message; }
    finally { open.disabled = connect.disabled = false; }
  };
  await launch();
}

$('#account-btn').addEventListener('click', (e) => {
  if (!me.signedIn) { e.preventDefault(); signIn(); }
});

async function viewSettings(r, t) {
  const s = await api('/api/settings');
  if (stale(t)) return;
  const cats = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic', 'filler'];
  main.innerHTML = `<div class="settings"><h1 class="page-title">Settings</h1>
    <section><h2>Account</h2>
      ${me.signedIn ? `<div class="btn-row">${me.photo ? `<img src="${esc(me.photo)}" style="width:48px;height:48px;border-radius:50%" alt="">` : ''}<div style="flex:1"><b>${esc(me.name)}</b><div class="muted">${esc(me.handle || '')}</div></div><button class="btn" id="logout">Sign out</button></div>
        <p class="muted small">Premium perks come from your account: no ads (this client never shows them anyway), Premium 1080p enhanced bitrate where offered, members-only videos you have access to, and your history, likes, playlists and subscriptions.</p>`
      : `<p>Connect your YouTube account to see your subscriptions, playlists, and history.</p>
      <button class="btn primary" id="signin-go">Sign in with Google</button>
      <details style="margin-top:16px"><summary>Other sign-in options</summary>
      <p>Paste a YouTube session from a cookies file.</p>
      <div class="field" style="display:block"><label>Paste a <code>cookies.txt</code> (Netscape format) exported from youtube.com</label><textarea id="ck" rows="4" placeholder="# Netscape HTTP Cookie File"></textarea><div class="btn-row" style="margin-top:8px"><button class="btn" id="ck-go">Use these cookies</button></div></div></details>`}
      <p class="err" id="auth-err">${esc(me.error || '')}</p>
    </section>
    <section><h2>Playback</h2>
      <div class="field"><label>Default quality</label><select id="s-q">${[144, 240, 360, 480, 720, 1080, 1440, 2160, 4320].map((q) => `<option value="${q}" ${store.get('quality', s.defaultQuality) == q ? 'selected' : ''}>${q}p</option>`).join('')}</select></div>
      <div class="field"><label>Preferred codec</label><select id="s-codec">${[['auto', 'Auto (VP9 → H.264 → AV1)'], ['vp9', 'VP9'], ['h264', 'H.264 (lowest CPU)'], ['av1', 'AV1']].map(([v, l]) => `<option value="${v}" ${s.preferCodec === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Autoplay next video</label><input type="checkbox" id="s-auto" ${s.autoplay ? 'checked' : ''}></div>
      <div class="field"><label>Audio-only mode by default (background listening)</label><input type="checkbox" id="s-audio" ${store.get('audioOnly', false) ? 'checked' : ''}></div>
    </section>
    <section><h2>Appearance</h2>
      <div class="field"><label>Theme</label><select id="s-theme">${[['', 'System'], ['dark', 'Dark'], ['light', 'Light']].map(([v, l]) => `<option value="${v}" ${store.get('theme', '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Accent colour<br><span class="muted small">Used by the video player, music bar, full-screen player and music lights.</span></label>
        <div class="swatches" role="radiogroup" aria-label="Accent colour">${ACCENTS.map(([name, hex]) => `<button class="swatch" role="radio" data-accent="${hex}" style="--swatch:${hex}" aria-label="${name}" title="${name}"></button>`).join('')}<label class="swatch custom" title="Custom colour"><input type="color" id="s-accent" aria-label="Custom accent colour"></label></div></div>
      <div class="field"><label>Full-screen player background</label><select id="s-ambience">${[['artwork', 'Album artwork colours'], ['accent', 'Accent colour only']].map(([v, l]) => `<option value="${v}" ${store.get('ambience', 'artwork') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </section>
    <section><h2>Music</h2>
      ${[['fadeIn', 'Fade in at the start of a song', 10], ['fadeOut', 'Fade out at the end of a song', 12]].map(([k, l, max]) => `<div class="field"><label for="s-${k}">${l}</label><div class="range-out"><input type="range" id="s-${k}" data-mpref="${k}" min="0" max="${max}" step="0.5" value="${store.get('m.' + k, MUSIC_PREFS[k])}"><output></output></div></div>`).join('')}
      <div class="field"><label for="s-fadePause">Fade when pausing and resuming</label><input type="checkbox" id="s-fadePause" ${store.get('m.fadePause', MUSIC_PREFS.fadePause) ? 'checked' : ''}></div>
      <div class="field"><label for="s-ahead">Songs to prepare ahead<br><span class="muted small">Downloaded in the background so skipping starts instantly.</span></label><div class="range-out"><input type="range" id="s-ahead" data-mpref="ahead" min="1" max="6" step="1" value="${store.get('m.ahead', MUSIC_PREFS.ahead)}"><output></output></div></div>
    </section>
    <section><h2>SponsorBlock — auto-skip</h2><div class="checks">${cats.map((c) => `<label><input type="checkbox" data-cat="${c}" ${s.sponsorblock.includes(c) ? 'checked' : ''}> ${c.replace('_', ' ')}</label>`).join('')}</div>
      <p class="muted small">Unchecked categories still show on the seek bar with a skip button.</p></section>
    <section><h2>Region &amp; language</h2>
      <div class="field"><label>Content region (country code)</label><input id="s-region" value="${esc(s.region)}" size="4"></div>
      <div class="field"><label>Interface language</label><input id="s-lang" value="${esc(s.language)}" size="6"></div></section>
    <section><h2>Downloads</h2>
      <div class="field"><label>Default download quality</label><select id="s-dlq">${['best', '2160', '1440', '1080', '720', '480', '360'].map((q) => `<option value="${q}" ${s.downloadQuality === q ? 'selected' : ''}>${q === 'best' ? 'Best available' : q + 'p'}</option>`).join('')}</select></div>
</section>
    <section><h2>Playback engine</h2>
      <p class="muted small">YouTube changes regularly break playback until yt-dlp is updated. Pulsar checks every few hours and updates itself when songs or videos stop loading.</p>
      <div class="field"><label>Update automatically</label><input type="checkbox" id="s-engine-auto" ${s.autoUpdateEngine !== false ? 'checked' : ''}></div>
      <div class="field"><label id="engine-status" role="status" aria-live="polite">Checking…</label><button class="btn" id="engine-check">Check for updates</button></div></section>
    <section><h2>About</h2><p class="muted small" id="app-version">Pulsar</p></section>
    <section><h2>Keyboard shortcuts</h2><p class="muted small">k/space play • j/l ±10s • ←/→ ±5s • ↑/↓ volume • 0–9 jump • f fullscreen • t theater • i miniplayer • c captions • m mute • &lt;/&gt; speed • Shift+N/P next/previous • ,/. frame step</p></section>
    </div>`;
  const save = (patch) => api('/api/settings', { method: 'POST', body: patch }).then((x) => { Object.assign(SETTINGS, x); toast('Saved'); });
  $('#s-q').onchange = (e) => { store.set('quality', Number(e.target.value)); save({ defaultQuality: Number(e.target.value) }); };
  $('#s-codec').onchange = (e) => save({ preferCodec: e.target.value });
  $('#s-auto').onchange = (e) => save({ autoplay: e.target.checked });
  $('#s-audio').onchange = (e) => { store.set('audioOnly', e.target.checked); player.audioOnly = e.target.checked; toast('Saved'); };
  $('#s-theme').onchange = (e) => { store.set('theme', e.target.value); applyTheme(); };
  const syncAccent = () => {
    const accent = currentAccent();
    main.querySelectorAll('[data-accent]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.accent === accent)));
    const custom = !ACCENTS.some(([, hex]) => hex === accent);
    $('#s-accent').value = accent;
    $('#s-accent').parentElement.classList.toggle('on', custom);
    $('#s-accent').parentElement.style.setProperty('--swatch', custom ? accent : '');
  };
  const setAccent = (hex) => { store.set('accent', hex); applyTheme(); syncAccent(); };
  main.querySelectorAll('[data-accent]').forEach((b) => b.onclick = () => setAccent(b.dataset.accent));
  $('#s-accent').oninput = (e) => setAccent(e.target.value);
  syncAccent();
  $('#s-ambience').onchange = (e) => { store.set('ambience', e.target.value); applyTheme(); };
  const fmtPref = (k, v) => k === 'ahead' ? `${v} song${v == 1 ? '' : 's'}` : Number(v) ? `${v} s` : 'Off';
  main.querySelectorAll('[data-mpref]').forEach((input) => {
    const k = input.dataset.mpref, out = input.nextElementSibling;
    out.textContent = fmtPref(k, input.value);
    input.oninput = () => { store.set('m.' + k, Number(input.value)); out.textContent = fmtPref(k, input.value); };
  });
  $('#s-fadePause').onchange = (e) => store.set('m.fadePause', e.target.checked);
  $('#s-region').onchange = (e) => save({ region: e.target.value.toUpperCase() });
  $('#s-lang').onchange = (e) => save({ language: e.target.value });
  $('#s-dlq').onchange = (e) => save({ downloadQuality: e.target.value });
  main.querySelectorAll('[data-cat]').forEach((cb) => cb.onchange = () => save({ sponsorblock: [...main.querySelectorAll('[data-cat]:checked')].map((x) => x.dataset.cat) }));
  api('/api/health').then((x) => { $('#app-version').textContent = `Pulsar ${x.version}`; }, () => {});
  $('#s-engine-auto').onchange = (e) => save({ autoUpdateEngine: e.target.checked });
  const showEngine = (st) => { $('#engine-status').textContent = engineText(st); $('#engine-check').disabled = !!st?.updating; };
  api('/api/ytdlp').then(showEngine, () => showEngine(null));
  $('#engine-check').onclick = async () => {
    showEngine({ updating: true });
    showEngine(await updateEngine());
  };
  const after = async (p) => {
    $('#auth-err').textContent = '';
    try { const res = await p; await loadMe(); toast(res.signedIn ? 'Signed in' : 'Cookies saved, but YouTube did not accept them'); route(); }
    catch (e) { $('#auth-err').textContent = e.message; }
  };
  $('#signin-go')?.addEventListener('click', signIn);
  $('#ck-go')?.addEventListener('click', () => after(api('/api/auth/cookies', { method: 'POST', body: { text: $('#ck').value } })));
  $('#logout')?.addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); await loadMe(); route(); });
}

// ---------------- playback engine (yt-dlp) ----------------
function engineText(st) {
  if (!st) return 'Engine status unavailable';
  if (st.updating) return 'Updating…';
  const v = st.current ? `yt-dlp ${st.current}` : 'yt-dlp';
  if (st.error) return `${v} — couldn't update: ${st.error}`;
  if (st.updateAvailable) return `${v} — update available (${st.latest})`;
  if (st.checkedAt) return `${v} — up to date, checked ${new Date(st.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return v;
}
async function updateEngine() {
  const before = (await api('/api/ytdlp').catch(() => null))?.current;
  const st = await api('/api/ytdlp/update', { method: 'POST', body: {} }).catch(() => null);
  if (st && !st.error && !st.updateAvailable) toast(before && st.current !== before ? `Playback engine updated to ${st.current}` : 'Playback engine is up to date');
  checkEngine(st);
  return st;
}
// Normally updates happen on their own; this banner only appears when that is off or failed.
async function checkEngine(st) {
  st ??= await api('/api/ytdlp').catch(() => null);
  const banner = $('#engine-update');
  banner.hidden = !st?.updateAvailable || st.updating;
  if (!banner.hidden) $('#engine-update-text').textContent = st.error ? `Playback fix available — automatic update failed: ${st.error}` : `Playback fix available (yt-dlp ${st.latest})`;
}
$('#engine-update-go').onclick = async (e) => {
  e.target.disabled = true; e.target.textContent = 'Updating…';
  await updateEngine();
  e.target.disabled = false; e.target.textContent = 'Update';
};
$('#engine-update-close').onclick = () => { $('#engine-update').hidden = true; };

const ACCENTS = [['Red', '#ff3b47'], ['Rose', '#f43f7f'], ['Violet', '#8b6cff'], ['Blue', '#3b82f6'], ['Teal', '#14b8a6'], ['Green', '#22c55e'], ['Amber', '#f59e0b']];
const currentAccent = () => { const a = store.get('accent', ''); return /^#[0-9a-f]{6}$/i.test(a) ? a.toLowerCase() : ACCENTS[0][1]; };
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb) => '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
// WCAG relative luminance, to pick readable text on the accent.
const luminance = (hex) => rgbOf(hex).map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
function applyTheme() {
  const root = document.documentElement;
  const th = store.get('theme', '');
  if (th) root.dataset.theme = th; else delete root.dataset.theme;
  const accent = currentAccent();
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-tint', hexOf(rgbOf(accent).map((c) => c + (255 - c) * 0.45)));
  root.style.setProperty('--accent-ink', luminance(accent) > 0.4 ? '#111114' : '#ffffff');
  root.dataset.ambience = store.get('ambience', 'artwork');
  dispatchEvent(new Event('themechange'));
}

// ---------------- chrome: search, sidebar, notifications ----------------
const input = $('#search-input');
const sug = $('#suggest');
let sugSel = -1;
let sugItems = null; // music suggestions can be tracks/artists, not just text
$('#search-form').onsubmit = (e) => {
  e.preventDefault();
  sug.hidden = true;
  const q = input.value.trim();
  if (!q) return;
  if (mode === 'music') return go('#/music/search?q=' + encodeURIComponent(q));
  const vid = q.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/);
  const list = q.match(/[?&]list=([\w-]+)/);
  if (vid) return go(`#/watch?v=${vid[1]}${list ? '&list=' + list[1] : ''}`);
  if (list) return go(`#/playlist/${list[1]}`);
  if (/^@[\w.-]+$/.test(q)) return go(`#/channel/${encodeURIComponent(q)}`);
  go('#/search?q=' + encodeURIComponent(q));
};
input.addEventListener('input', debounce(async () => {
  const q = input.value.trim();
  if (!q) { sug.hidden = true; return; }
  sugSel = -1;
  if (mode === 'music') {
    const list = await music.suggest(q).catch(() => []);
    sugItems = list;
    sug.innerHTML = list.map((s, i) => s.text != null ? `<li data-i="${i}">${esc(s.text)}</li>` : `<li data-i="${i}" class="rich"><img src="${esc(s.thumb)}" alt="" class="${s.kind === 'artist' ? 'round' : ''}"><span><b>${esc(s.title)}</b><small>${esc(s.kind[0].toUpperCase() + s.kind.slice(1))}${s.subtitle ? ' • ' + esc(s.subtitle.replace(/^(Song|Video|Album|Artist|Playlist) • /, '')) : ''}</small></span></li>`).join('');
    sug.hidden = !list.length || document.activeElement !== input;
    return;
  }
  const list = await api('/api/suggest?q=' + encodeURIComponent(q)).catch(() => []);
  sugItems = null;
  sug.innerHTML = list.map((s) => `<li>${esc(s)}</li>`).join('');
  sug.hidden = !list.length || document.activeElement !== input;
}, 150));
input.addEventListener('keydown', (e) => {
  const li = [...sug.children];
  if (sug.hidden || !li.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    sugSel = (sugSel + (e.key === 'ArrowDown' ? 1 : -1) + li.length) % li.length;
    li.forEach((x, i) => x.classList.toggle('sel', i === sugSel));
    if (!li[sugSel].classList.contains('rich')) input.value = li[sugSel].textContent;
  } else if (e.key === 'Enter' && sugSel >= 0 && li[sugSel].classList.contains('rich')) {
    e.preventDefault();
    pickSuggestion(li[sugSel]);
  } else if (e.key === 'Escape') sug.hidden = true;
});
function pickSuggestion(li) {
  sug.hidden = true;
  const it = sugItems?.[Number(li.dataset.i)];
  if (it && it.text == null) { input.blur(); return music.playSuggestion(it); }
  input.value = li.textContent;
  $('#search-form').requestSubmit();
}
input.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 150));
sug.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) pickSuggestion(li); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); input.focus(); return; }
  // Space/k control music whenever no video is on screen.
  if ((e.key === ' ' || e.key === 'k') && music.active && !document.body.classList.contains('watching') && (!current || $('#mini').hidden)) { e.preventDefault(); music.toggle(); }
});

$('#menu-btn').onclick = () => {
  if (innerWidth <= 1000 || document.body.classList.contains('watching')) document.body.classList.toggle('side-open');
  else document.body.classList.toggle('collapsed');
};
main.addEventListener('click', () => document.body.classList.remove('side-open'));

$('#notif-btn').onclick = async () => {
  const pop = $('#notif-pop');
  if (!pop.hidden) { pop.hidden = true; return; }
  pop.hidden = false;
  if (!me.signedIn) { pop.innerHTML = '<p style="padding:16px">Sign in to see notifications.</p>'; return; }
  pop.innerHTML = '<div class="spinner"></div>';
  const n = await api('/api/notifications').catch((e) => ({ items: [], error: e.message }));
  pop.innerHTML = n.items.length ? n.items.map((x) => `<a class="notif ${x.read ? '' : 'unread'}" href="${x.videoId ? '#/watch?v=' + x.videoId : '#'}"><img class="av" src="${esc(x.avatar)}" alt=""><div><div>${esc(x.text)}</div><div class="muted small">${esc(x.when)}</div></div>${x.thumb ? `<img class="th" src="${esc(x.thumb)}" alt="">` : ''}</a>`).join('') : `<p style="padding:16px">${esc(n.error || 'No notifications')}</p>`;
};
document.addEventListener('pointerdown', (e) => { const pop = $('#notif-pop'); if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#notif-btn')) pop.hidden = true; });
$('#notif-pop').addEventListener('click', (e) => { if (e.target.closest('a')) $('#notif-pop').hidden = true; });

async function loadMe() {
  me = await api('/api/me').catch(() => ({ signedIn: false }));
  const btn = $('#account-btn');
  btn.innerHTML = me.signedIn && me.photo ? `<img src="${esc(me.photo)}" alt="">` : `<span class="avatar-fallback">${me.signedIn ? esc((me.name || '?')[0]) : '?'}</span>`;
  btn.title = me.signedIn ? `${me.name} ${me.handle || ''}` : 'Sign in';
  const side = $('#side-subs');
  if (!me.signedIn) { side.innerHTML = '<a href="#/settings" class="muted">Sign in to see channels</a>'; return; }
  const ch = await api('/api/feed/channels').catch(() => ({ items: [] }));
  side.innerHTML = ch.items.filter((c) => c.kind === 'channel').slice(0, 40).map((c) => `<a href="#/channel/${esc(c.id)}"><img loading="lazy" src="${esc(c.thumb)}" alt="">${esc(c.title)}</a>`).join('') + (ch.items.length > 40 ? '<a href="#/channels">Show all</a>' : '');
}

// ---------------- music ----------------
const music = createMusic({
  main,
  go,
  stale,
  me: () => me,
  dropdown,
  infinite,
  signinPrompt,
  subscribeBtn,
  setSearch: (q) => { input.value = q; },
  download: (it) => startDownload(it, 'audio'),
  // Only one thing plays at a time: starting music pauses the video (and closes the mini-player).
  onMusicStart: () => {
    if (!current) return;
    if (document.body.classList.contains('watching')) player.pause();
    else { player.stop(); current = null; $('#mini').hidden = true; }
  },
  claimSession: (who) => { sessionOwner = who; },
  musicOwnsSession: () => sessionOwner === 'music',
});
player.on('play', () => {
  if (music.playing) music.pause();
  if (sessionOwner !== 'video') { sessionOwner = 'video'; player.mediaSession(); }
});

// ---------------- boot ----------------
applyTheme();
// Version in the top bar, e.g. "v26.5". Patch zeros are dropped; development builds show their git state.
api('/api/health').then((x) => {
  const chip = $('#app-version-chip');
  chip.textContent = String(x.version || '').replace(/^(v\d+\.\d+)\.0$/, '$1');
  chip.title = `Pulsar ${x.version}`;
  chip.hidden = !x.version;
}, () => {});
window.SETTINGS = Object.assign(window.SETTINGS, await api('/api/settings').catch(() => ({})));
loadMe().then(() => { const r = parseRoute(); const p = r.parts[0]; if (['', 'subscriptions', 'history', 'library', 'settings'].includes(p || '') || (p === 'music' && r.parts[1] === 'library')) route(); });
route();
checkEngine();
setInterval(() => checkEngine(), 30 * 60e3);
