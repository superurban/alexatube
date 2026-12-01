// Optional YouTube Data API v3 (YOUTUBE_API_KEY). A search takes ~0.3 s here versus 2–5 s through yt-dlp, which
// matters because Alexa drops a skill response after 8 s. Quota: a search costs 100 of 10,000 free units per day.
// Every function returns the same shapes as the yt-dlp variants in youtube.js, which stay the fallback.
import { config } from './config.js';

export const apiEnabled = () => Boolean(config.youtubeApiKey);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const unescape = (s) => String(s || '').replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITIES[e]);

async function api(resource, params, timeout = 4000) {
  const qs = new URLSearchParams({ ...params, key: config.youtubeApiKey });
  const res = await fetch(`${config.youtubeApiUrl}/${resource}?${qs}`, { signal: AbortSignal.timeout(timeout) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`YouTube API ${resource}: ${res.status} ${body?.error?.message || ''}`.trim());
  return body;
}

/** ISO 8601 duration (PT1H2M3S) → seconds */
export function isoSeconds(d) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || '');
  if (!m) return null;
  const [, D = 0, H = 0, M = 0, S = 0] = m.map((x) => Number(x || 0));
  return ((D * 24 + H) * 60 + M) * 60 + S;
}

const lang = (locale) => String(locale || '').slice(0, 2).toLowerCase() || undefined;

/** Video search → [{id,title,duration,live_status}] (same fields as yt-dlp flat entries) */
export async function apiSearchVideos(q, { max = 15, locale } = {}) {
  const s = await api('search', {
    part: 'snippet',
    type: 'video',
    maxResults: String(max),
    q,
    ...(lang(locale) ? { relevanceLanguage: lang(locale) } : {}),
  });
  const ids = (s.items || []).map((i) => i.id?.videoId).filter(Boolean);
  if (!ids.length) return [];
  // durations for the music filter (1 quota unit)
  const v = await api('videos', { part: 'contentDetails,snippet', id: ids.join(',') });
  const byId = new Map((v.items || []).map((i) => [i.id, i]));
  return ids
    .map((id) => {
      const i = byId.get(id);
      if (!i) return null;
      return {
        id,
        title: unescape(i.snippet?.title) || id,
        duration: isoSeconds(i.contentDetails?.duration),
        live_status: i.snippet?.liveBroadcastContent === 'live' ? 'is_live' : null,
      };
    })
    .filter(Boolean);
}

const thumb = (t) => (t?.high || t?.medium || t?.default)?.url || '';

/** Playlist search → [{id,url,title,channel,count,thumbnail}] */
export async function apiSearchPlaylists(q, { max = 20 } = {}) {
  const s = await api('search', { part: 'snippet', type: 'playlist', maxResults: String(max), q });
  const items = (s.items || []).filter((i) => i.id?.playlistId);
  if (!items.length) return [];
  const p = await api('playlists', { part: 'contentDetails', id: items.map((i) => i.id.playlistId).join(',') });
  const counts = new Map((p.items || []).map((i) => [i.id, i.contentDetails?.itemCount ?? null]));
  return items.map((i) => {
    const id = i.id.playlistId;
    return {
      id,
      url: `https://www.youtube.com/playlist?list=${id}`,
      title: unescape(i.snippet?.title) || id,
      channel: unescape(i.snippet?.channelTitle),
      count: counts.get(id) ?? null,
      thumbnail: thumb(i.snippet?.thumbnails),
    };
  });
}

/** Playlist contents → { title, tracks: [{id,title}] } (first `max` entries) */
export async function apiPlaylist(listId, { max = 200 } = {}) {
  const meta = await api('playlists', { part: 'snippet', id: listId });
  const title = unescape(meta.items?.[0]?.snippet?.title);
  const tracks = [];
  let pageToken = '';
  do {
    const r = await api('playlistItems', {
      part: 'snippet',
      playlistId: listId,
      maxResults: '50',
      ...(pageToken ? { pageToken } : {}),
    });
    for (const i of r.items || []) {
      const id = i.snippet?.resourceId?.videoId;
      const t = unescape(i.snippet?.title);
      if (!id || /^(private|deleted) video$/i.test(t)) continue;
      tracks.push({ id, title: t || id });
    }
    pageToken = r.nextPageToken || '';
  } while (pageToken && tracks.length < max);
  return { title, tracks: tracks.slice(0, max) };
}
