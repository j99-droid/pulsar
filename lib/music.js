// Flattens YouTube Music (youtubei.js `yt.music`) nodes into small JSON items for the Music UI.
import { txt, bestThumb } from './normalize.js';

// Music art comes as googleusercontent URLs with a size suffix; ask for a bigger square.
export function art(thumbs, size = 544) {
  const arr = Array.isArray(thumbs) ? thumbs : thumbs?.contents || [];
  const url = bestThumb(arr);
  return url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`).replace(/=s\d+/, `=s${size}`);
}

const people = (list) => (list || []).filter((a) => a?.name).map((a) => ({ name: a.name, id: a.channel_id && a.channel_id !== 'N/A' ? a.channel_id : '' }));

function flexText(n, i) {
  return txt(n.flex_columns?.[i]?.title);
}

const KIND = { song: 'song', video: 'video', non_music_track: 'video', album: 'album', playlist: 'playlist', artist: 'artist', library_artist: 'artist', podcast_show: 'playlist', episode: 'video' };

export function item(n) {
  if (!n || typeof n !== 'object') return null;
  switch (n.type) {
    case 'MusicResponsiveListItem': {
      const kind = KIND[n.item_type] || (n.id?.length === 11 ? 'song' : null);
      if (!kind || !n.id) return null;
      const title = n.title || n.name || flexText(n, 0);
      const artists = people(n.artists?.length ? n.artists : n.authors?.length ? n.authors : n.author ? [n.author] : []);
      let sub = flexText(n, 1);
      if (kind === 'song' || kind === 'video') sub = artists.map((a) => a.name).join(', ') || sub.replace(/^(Song|Video) • /, '');
      return {
        kind,
        id: n.id,
        title,
        subtitle: sub,
        artists,
        album: n.album?.name ? { id: n.album.id || '', name: n.album.name } : null,
        duration: n.duration?.text || txt(n.fixed_columns?.[0]?.title) || '',
        seconds: n.duration?.seconds || 0,
        thumb: art(n.thumbnail?.contents, kind === 'artist' ? 400 : 226),
        index: txt(n.index),
        plays: n.views || '',
      };
    }
    case 'MusicTwoRowItem': {
      const kind = KIND[n.item_type] || (n.id?.startsWith('MPRE') ? 'album' : n.id?.startsWith('UC') ? 'artist' : n.id?.length === 11 ? 'song' : 'playlist');
      if (!n.id) return null;
      return {
        kind,
        id: kind === 'playlist' ? n.id.replace(/^VL/, '') : n.id,
        title: txt(n.title),
        subtitle: txt(n.subtitle),
        artists: people(n.artists?.length ? n.artists : n.author ? [n.author] : []),
        thumb: art(n.thumbnail, kind === 'song' || kind === 'video' ? 400 : 400),
        year: n.year || '',
      };
    }
    case 'PlaylistPanelVideo':
      return {
        kind: 'song',
        id: n.video_id,
        title: txt(n.title),
        subtitle: people(n.artists).map((a) => a.name).join(', ') || n.author || '',
        artists: people(n.artists),
        album: n.album?.name ? { id: n.album.id || '', name: n.album.name } : null,
        duration: n.duration?.text || '',
        seconds: n.duration?.seconds || 0,
        thumb: art(n.thumbnail, 226),
      };
    case 'PlaylistPanelVideoWrapper':
      return item(n.primary);
    case 'MusicMultiRowListItem':
      return { kind: 'video', id: n.endpoint?.payload?.videoId || '', title: txt(n.title), subtitle: txt(n.subtitle), thumb: art(n.thumbnail?.contents, 226), artists: [] };
    case 'MusicNavigationButton': {
      const p = n.endpoint?.payload || {};
      return p.browseId ? { kind: 'mood', id: p.browseId, params: p.params || '', title: n.button_text, color: n.color || null } : null;
    }
  }
  return null;
}

export const items = (arr) => (arr || []).map(item).filter((x) => x && x.id);

// A carousel / shelf → { title, items, layout }.
export function section(s) {
  if (!s) return null;
  const title = txt(s.header?.title) || txt(s.title) || '';
  const list = items(s.contents);
  if (!list.length) return null;
  const rows = s.type === 'MusicShelf' || s.contents?.[0]?.type === 'MusicResponsiveListItem';
  return { title, items: list, layout: list[0].kind === 'mood' ? 'moods' : rows ? 'rows' : 'cards', strapline: txt(s.header?.strapline) };
}

export const sections = (arr) => (arr || []).map(section).filter(Boolean);

// The "top result" card on an all-results search.
export function topResult(c) {
  if (c?.type !== 'MusicCardShelf') return null;
  const ep = c.on_tap?.payload || c.title?.endpoint?.payload || {};
  const id = ep.videoId || ep.browseId || '';
  const subtitle = txt(c.subtitle);
  const kindWord = subtitle.split(' • ')[0].toLowerCase();
  const kind = ep.videoId ? (kindWord === 'video' ? 'video' : 'song') : id.startsWith('MPRE') ? 'album' : id.startsWith('UC') ? 'artist' : 'playlist';
  return { kind, id: kind === 'playlist' ? id.replace(/^VL/, '') : id, title: txt(c.title), subtitle, thumb: art(c.thumbnail?.contents, 400), extra: items(c.contents) };
}

export function header(h) {
  if (!h) return {};
  return {
    title: txt(h.title),
    subtitle: [txt(h.subtitle), txt(h.second_subtitle)].filter(Boolean).join(' • '),
    author: txt(h.strapline_text_one) || h.author?.name || '',
    authorId: h.strapline_text_one?.endpoint?.payload?.browseId || h.author?.channel_id || '',
    description: txt(h.description?.description) || txt(h.description) || '',
    thumb: art(h.thumbnail?.contents || h.thumbnail || h.thumbnails || h.foreground_thumbnail, 800),
  };
}
