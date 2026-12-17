// Turns youtubei.js parser nodes into small, flat JSON items the UI can render.

export const txt = (t) => {
  if (t == null) return '';
  if (typeof t === 'string') return t;
  if (typeof t.text === 'string') return t.text;
  if (typeof t.toString === 'function' && t.toString !== Object.prototype.toString) return t.toString();
  return '';
};

export function bestThumb(arr) {
  if (!Array.isArray(arr) || !arr.length) return '';
  const sorted = [...arr].filter((t) => t?.url).sort((a, b) => (b.width || 0) - (a.width || 0));
  let url = sorted[0]?.url || '';
  if (url.startsWith('//')) url = 'https:' + url;
  return url;
}

// Find the first thumbnail-ish array anywhere under a node.
function findImages(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 6) return null;
  if (Array.isArray(o)) {
    if (o.length && typeof o[0]?.url === 'string') return o;
    for (const v of o) { const r = findImages(v, depth + 1); if (r) return r; }
    return null;
  }
  for (const k of ['image', 'thumbnails', 'thumbnail', 'primary_thumbnail', 'contents']) {
    if (o[k]) { const r = findImages(o[k], depth + 1); if (r) return r; }
  }
  return null;
}

const author = (a) => ({
  channel: a?.name || txt(a) || '',
  channelId: a?.id && a.id !== 'N/A' ? a.id : '',
  channelThumb: bestThumb(a?.thumbnails),
});

function lockup(n) {
  const md = n.metadata;
  const rows = md?.metadata?.metadata_rows || [];
  const parts = rows.map((r) => (r.metadata_parts || []).map((p) => txt(p.text)).filter(Boolean));
  let duration = '';
  let live = false;
  const overlays = n.content_image?.overlays || [];
  for (const o of overlays) {
    for (const b of o.badges || []) {
      const t = b.text || '';
      if (/^\d+(:\d+)+$/.test(t)) duration = t;
      if (/live/i.test(t) || b.badge_style === 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE') live = true;
    }
    if (o.text && /^\d+(:\d+)+$/.test(o.text)) duration = o.text;
  }
  let channelId = '';
  const ep = md?.image?.renderer_context?.command_context?.on_tap;
  if (ep?.payload?.browseId) channelId = ep.payload.browseId;
  const kind = { VIDEO: 'video', LOCKUP_CONTENT_TYPE_VIDEO: 'video', PLAYLIST: 'playlist', LOCKUP_CONTENT_TYPE_PLAYLIST: 'playlist', ALBUM: 'playlist', PODCAST: 'playlist', CHANNEL: 'channel' }[n.content_type] || (n.content_id?.length === 11 ? 'video' : 'playlist');
  const item = {
    kind,
    id: n.content_id,
    title: txt(md?.title),
    thumb: bestThumb(findImages(n.content_image)),
    channel: parts.length > 1 ? parts[0]?.[0] || '' : '',
    channelId,
    channelThumb: bestThumb(findImages(md?.image)),
    meta: (parts.length > 1 ? parts[1] : parts[0] || []).join(' • '),
    duration,
    live,
  };
  if (kind === 'playlist') {
    const count = overlays.flatMap((o) => o.badges || []).map((b) => b.text).find((t) => /video|episode|lesson/i.test(t || ''));
    item.count = count || '';
  }
  return item;
}

export function normalize(n) {
  if (!n || typeof n !== 'object' || !n.type) return null;
  switch (n.type) {
    case 'Video':
    case 'GridVideo':
    case 'CompactVideo':
    case 'PlaylistVideo':
    case 'PlaylistPanelVideo':
    case 'WatchCardCompactVideo':
    case 'VideoCard': {
      const id = n.video_id || n.id;
      if (!id) return null;
      const badges = (n.badges || []).map((b) => b.label || b.style || '');
      const dur = txt(n.length_text) || n.duration?.text || '';
      return {
        kind: 'video',
        id,
        title: txt(n.title),
        thumb: bestThumb(n.thumbnails) || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        ...author(n.author),
        meta: [txt(n.short_view_count) || txt(n.view_count), txt(n.published)].filter(Boolean).join(' • '),
        duration: dur && dur !== 'N/A' ? dur : '',
        live: n.is_live || badges.some((b) => /LIVE/i.test(b)),
        upcoming: !!n.upcoming,
        desc: txt(n.description_snippet) || txt(n.snippets?.[0]?.text),
        setVideoId: n.set_video_id,
        members: badges.some((b) => /MEMBER/i.test(b)),
      };
    }
    case 'ReelItem':
    case 'ShortsLockupView': {
      const id = n.id || n.on_tap_endpoint?.payload?.videoId || n.entity_id?.replace(/^shorts-shelf-item-/, '');
      if (!id) return null;
      return {
        kind: 'short',
        id,
        title: txt(n.title) || n.overlay_metadata?.primary_text?.text || n.accessibility_text || '',
        thumb: bestThumb(n.thumbnails || n.thumbnail) || `https://i.ytimg.com/vi/${id}/oardefault.jpg`,
        meta: txt(n.views) || n.overlay_metadata?.secondary_text?.text || '',
      };
    }
    case 'LockupView':
      if (!n.content_id) return null;
      return lockup(n);
    case 'Channel':
    case 'GridChannel':
    case 'ChannelCard': {
      const id = n.id || n.author?.id;
      if (!id) return null;
      return {
        kind: 'channel',
        id,
        title: n.author?.name || txt(n.title),
        thumb: bestThumb(n.author?.thumbnails || n.thumbnails),
        meta: [txt(n.subscriber_count) || txt(n.subscribers), txt(n.video_count) || txt(n.videos)].filter((s) => s && s !== 'N/A').join(' • '),
        desc: txt(n.description_snippet),
      };
    }
    case 'Playlist':
    case 'GridPlaylist':
    case 'CompactPlaylist': {
      const id = n.id;
      if (!id) return null;
      return {
        kind: 'playlist',
        id,
        title: txt(n.title),
        thumb: bestThumb(n.thumbnails?.[0]?.url ? n.thumbnails : findImages(n)),
        ...author(n.author),
        count: txt(n.video_count) || txt(n.video_count_short),
      };
    }
    default:
      return null;
  }
}

// youtubei.js wraps some parsed results in SuperParsedResult (private field).
const unwrap = (o) => {
  if (o && typeof o === 'object' && typeof o.is_array === 'boolean' && typeof o.item === 'function') {
    return o.is_null ? null : o.is_array ? o.array() : o.item();
  }
  return o;
};

const SKIP_KEYS = new Set(['menu', 'endpoint', 'on_tap_endpoint', 'navigation_endpoint', 'service_endpoint', 'service_endpoints', 'thumbnail_overlays', 'accessibility', 'badges', 'author', 'renderer_context', 'contents_memo', 'header_memo', 'on_response_received_commands_memo', 'on_response_received_actions_memo', 'continuation_contents_memo', 'header']);

// Walk any parsed response and pull out renderable items, de-duplicated, in order.
export function collect(root, { limit = 500 } = {}) {
  const out = [];
  const seen = new Set();
  const visited = new WeakSet();
  const walk = (o, depth) => {
    o = unwrap(o);
    if (!o || typeof o !== 'object' || depth > 40 || out.length >= limit) return;
    if (visited.has(o)) return;
    visited.add(o);
    if (o.type) {
      const item = normalize(o);
      if (item) {
        const key = item.kind + ':' + item.id;
        if (!seen.has(key)) { seen.add(key); out.push(item); }
        return;
      }
    }
    if (Array.isArray(o)) { for (const v of o) walk(v, depth + 1); return; }
    for (const [k, v] of Object.entries(o)) {
      if (SKIP_KEYS.has(k)) continue;
      if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(root, 0);
  return out;
}

// Generic deep search for the first node matching a predicate.
export function find(root, pred, depth = 0, visited = new WeakSet()) {
  root = unwrap(root);
  if (!root || typeof root !== 'object' || depth > 40 || visited.has(root)) return null;
  visited.add(root);
  if (pred(root)) return root;
  for (const v of Array.isArray(root) ? root : Object.values(root)) {
    const r = find(v, pred, depth + 1, visited);
    if (r) return r;
  }
  return null;
}

export function comment(thread) {
  const c = thread.comment || thread;
  return {
    id: c.comment_id,
    text: txt(c.content),
    author: c.author?.name || '',
    authorId: c.author?.id || '',
    authorThumb: bestThumb(c.author?.thumbnails),
    likes: c.like_count || '',
    published: c.published_time || txt(c.published) || '',
    replies: Number(String(c.reply_count || '0').replace(/\D/g, '')) || 0,
    pinned: !!c.is_pinned,
    hearted: !!c.is_hearted,
    isOwner: !!c.author_is_channel_owner,
    member: !!c.is_member,
  };
}
