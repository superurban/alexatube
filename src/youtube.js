import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config, getPlaylists } from './config.js';

const ID_RE = /^[\w-]{11}$/;
export const isVideoId = (s) => typeof s === 'string' && ID_RE.test(s);

/* ---------- yt-dlp ---------- */

export function ytdlp(args, timeout) {
  const full = [...config.ytdlpArgs, '--no-warnings'];
  if (config.cookiesFile) full.push('--cookies', config.cookiesFile);
  full.push(...args);
  return new Promise((resolve, reject) => {
    execFile(
      config.ytdlp,
      full,
      { timeout, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          err.message = `${err.message}\n${stderr}`.slice(0, 2000);
          return reject(err);
        }
        resolve(stdout);
      },
    );
  });
}

/** Update yt-dlp regularly – YouTube changes constantly. */
export function startAutoUpdate() {
  if (!config.autoUpdate) return;
  const update = () =>
    execFile(config.ytdlp, ['-U'], { timeout: 120000 }, (err, out) => {
      if (err) console.warn('yt-dlp -U fehlgeschlagen:', err.message.split('\n')[0]);
      else console.log('yt-dlp:', out.trim().split('\n').pop());
    });
  update();
  setInterval(update, 12 * 3600 * 1000).unref();
}

/* ---------- Playlists ---------- */

const plFile = () => path.join(config.dataDir, 'playlist-cache.json');
const PL_TTL = 60 * 60 * 1000;
/** key -> { at, tracks: [{id,title}] } */
const plCache = new Map();
const plInflight = new Map();

try {
  const disk = JSON.parse(fs.readFileSync(plFile(), 'utf8'));
  // at: 0 → counts as stale but serves as fallback if YouTube is unreachable
  for (const [k, v] of Object.entries(disk)) plCache.set(k, { at: 0, tracks: v.tracks });
} catch {}

function persistPlaylists() {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(plFile(), JSON.stringify(Object.fromEntries(plCache)));
  } catch (e) {
    console.warn('Playlist cache not writable:', e.message);
  }
}

/** Verwirft den Track-Cache einzelner Playlists (z.B. nach geänderter URL). */
export function dropPlaylistCache(keys) {
  for (const k of keys) plCache.delete(k);
  persistPlaylists();
}

const parseTracks = (info) =>
  (info.entries || [])
    .filter((e) => e && isVideoId(e.id) && !/^\[(private|deleted) video\]$/i.test(e.title || ''))
    .map((e) => ({ id: e.id, title: e.title || e.id }));

/** Lädt eine beliebige Playlist per URL (ohne Cache/Konfiguration), z.B. ein Suchtreffer → { title, tracks }. */
export async function loadPlaylistByUrl(url) {
  const info = JSON.parse(await ytdlp(['--flat-playlist', '--dump-single-json', url], 150000));
  const tracks = parseTracks(info);
  if (!tracks.length) throw new Error('Playlist contains no playable videos');
  return { title: info.title || '', tracks };
}

/** Liefert [{id,title}] der Playlist (aus Cache, wenn frisch). */
export function getTracks(key) {
  const cached = plCache.get(key);
  if (cached && Date.now() - cached.at < PL_TTL) return Promise.resolve(cached.tracks);
  if (plInflight.has(key)) return plInflight.get(key);

  const p = (async () => {
    const pl = getPlaylists().playlists[key];
    if (!pl) throw new Error(`Unbekannte Playlist: ${key}`);
    try {
      const out = await ytdlp(['--flat-playlist', '--dump-single-json', pl.url], 180000);
      const tracks = parseTracks(JSON.parse(out));
      if (!tracks.length) throw new Error('Playlist contains no playable videos');
      plCache.set(key, { at: Date.now(), tracks });
      persistPlaylists();
      return tracks;
    } catch (e) {
      if (cached) {
        console.warn(`Playlist ${key}: Aktualisierung fehlgeschlagen, nutze Cache.`, e.message.split('\n')[0]);
        return cached.tracks;
      }
      throw e;
    }
  })().finally(() => plInflight.delete(key));

  plInflight.set(key, p);
  return p;
}

/* ---------- Suche ---------- */

const SEARCH_COUNT = 10;
const SEARCH_TTL = 30 * 60 * 1000;
const searchCache = new Map();

/** Musik: keine Shorts und keine Stunden-Mixe, solange noch genug Treffer übrig bleiben. */
const MUSIC_SECONDS = [45, 15 * 60];
const inRange = (e) => e.duration == null || (e.duration >= MUSIC_SECONDS[0] && e.duration <= MUSIC_SECONDS[1]);

/** YouTube-Suche per yt-dlp (ytsearchN:) → [{id,title}]. kind 'music' filtert nach Länge. */
export async function searchTracks(query, kind = 'music') {
  const q = String(query).replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) throw new Error('Empty search query');
  const key = `${kind}|${q.toLowerCase()}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL) return hit.tracks;
  const out = await ytdlp(['--flat-playlist', '--dump-single-json', `ytsearch${SEARCH_COUNT}:${q}`], 60000);
  const found = (JSON.parse(out).entries || []).filter((e) => e && isVideoId(e.id) && e.live_status !== 'is_live');
  const fit = kind === 'music' ? found.filter(inRange) : found;
  const tracks = (fit.length >= 3 || !found.length ? fit : found).map((e) => ({ id: e.id, title: e.title || e.id }));
  if (!tracks.length) throw new Error('No results');
  if (searchCache.size > 50) searchCache.clear();
  searchCache.set(key, { at: Date.now(), tracks });
  return tracks;
}

/* ---------- Playlist-Suche (Admin + Sprache) ---------- */

export function pickThumb(thumbs) {
  const list = (thumbs || []).filter((t) => t?.url?.startsWith('https://')).sort((a, b) => (a.width || 0) - (b.width || 0));
  return (list.find((t) => (t.width || 0) >= 300) || list.at(-1))?.url || '';
}

export const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const memo = new Map();
const MEMO_TTL = 30 * 60 * 1000;
export function cached(key, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < MEMO_TTL) return hit.p;
  if (memo.size > 100) memo.clear();
  const p = fn();
  memo.set(key, { at: Date.now(), p });
  p.catch(() => memo.delete(key));
  return p;
}

/** YouTube-Playlists zu einem Suchbegriff → [{id,url,title,channel,count,thumbnail}] */
export const searchPlaylists = (q) =>
  cached(`s|${q.toLowerCase()}`, async () => {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAw%253D%253D`;
    const info = JSON.parse(await ytdlp(['--flat-playlist', '--dump-single-json', '--playlist-end', '24', url], 60000));
    const seen = new Set();
    const results = [];
    for (const e of info.entries || []) {
      // Mixes (RD…) sind endlos und taugen nicht als Playlist
      const id = String(e?.id || '');
      if (!/^(PL|OLAK5uy_|UU|FL)[\w-]{8,}$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      results.push({
        id,
        url: `https://www.youtube.com/playlist?list=${id}`,
        title: e.title || id,
        channel: e.channel || e.uploader || '',
        count: num(e.playlist_count ?? e.n_entries),
        thumbnail: pickThumb(e.thumbnails),
      });
    }
    return results;
  });

/* ---------- Hörspiel-Folgen ---------- */

const EPISODE_SEARCH_COUNT = 30;
const EPISODE_RE = /(?:folge|episode|episodio|épisode|ep\.?)\s*(\d{1,4})\b/i;
const episodeCache = new Map();

/**
 * Sucht die Folgen einer Hörspielserie auf YouTube und liest die Folgennummer aus dem Titel.
 * Liefert [{id,title,num}] aufsteigend nach Nummer (eine Folge pro Nummer).
 */
export async function searchEpisodes(series, word = 'Folge') {
  const q = String(series).replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!q) throw new Error('Empty series name');
  const key = `${q.toLowerCase()}|${word}`;
  const hit = episodeCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL) return hit.episodes;
  const out = await ytdlp(
    ['--flat-playlist', '--dump-single-json', `ytsearch${EPISODE_SEARCH_COUNT}:${q} ${word}`],
    60000,
  );
  const byNum = new Map();
  for (const e of JSON.parse(out).entries || []) {
    if (!e || !isVideoId(e.id) || e.live_status === 'is_live') continue;
    const m = EPISODE_RE.exec(e.title || '');
    if (!m) continue;
    const num = Number(m[1]);
    if (!byNum.has(num)) byNum.set(num, { id: e.id, title: e.title, num });
  }
  const episodes = [...byNum.values()].sort((a, b) => a.num - b.num);
  if (episodeCache.size > 50) episodeCache.clear();
  episodeCache.set(key, { at: Date.now(), episodes });
  return episodes;
}

/* ---------- Audio-Download ---------- */

export const audioFile = (id) => path.join(config.cacheDir, `${id}.mp3`);

let active = 0;
const waiters = [];
const MAX_PARALLEL = 2;
async function acquire() {
  if (active >= MAX_PARALLEL) await new Promise((r) => waiters.push(r));
  active++;
}
function release() {
  active--;
  waiters.shift()?.();
}

const inflight = new Map();

/** Stellt sicher, dass id.mp3 im Cache liegt. Memoisiert laufende Downloads. */
export function ensureAudio(id) {
  if (!isVideoId(id)) return Promise.reject(new Error('Invalid video ID'));
  const file = audioFile(id);
  if (fs.existsSync(file)) {
    const now = new Date();
    fsp.utimes(file, now, now).catch(() => {});
    return Promise.resolve(file);
  }
  if (inflight.has(id)) return inflight.get(id);

  const p = (async () => {
    await acquire();
    try {
      await fsp.mkdir(config.cacheDir, { recursive: true });
      console.log('Lade', id);
      await ytdlp(
        [
          '-f', 'bestaudio',
          '-x', '--audio-format', 'mp3', '--audio-quality', config.bitrate,
          '--no-playlist', '--no-progress',
          '-o', path.join(config.cacheDir, '%(id)s.%(ext)s'),
          `https://www.youtube.com/watch?v=${id}`,
        ],
        10 * 60 * 1000,
      );
      if (!fs.existsSync(file)) throw new Error('Download produced no file');
      pruneCache().catch(() => {});
      return file;
    } finally {
      release();
    }
  })().finally(() => inflight.delete(id));

  p.catch((e) => console.warn(`Download ${id} fehlgeschlagen:`, e.message.split('\n').slice(0, 3).join(' | ')));
  inflight.set(id, p);
  return p;
}

/** Delete oldest files until the cache is below the limit. */
async function pruneCache() {
  const names = (await fsp.readdir(config.cacheDir)).filter((n) => n.endsWith('.mp3'));
  const files = [];
  let total = 0;
  for (const n of names) {
    const st = await fsp.stat(path.join(config.cacheDir, n)).catch(() => null);
    if (!st) continue;
    files.push({ n, size: st.size, t: st.mtimeMs });
    total += st.size;
  }
  files.sort((a, b) => a.t - b.t);
  const protectAfter = Date.now() - 30 * 60 * 1000; // never delete recently used files
  for (const f of files) {
    if (total <= config.cacheMaxBytes) break;
    if (f.t > protectAfter) break;
    await fsp.unlink(path.join(config.cacheDir, f.n)).catch(() => {});
    total -= f.size;
  }
}

/* ---------- signierte Audio-URLs ---------- */

export function sign(id) {
  return crypto.createHmac('sha256', config.audioSecret).update(id).digest('hex').slice(0, 32);
}

export function verifySig(id, sig) {
  if (typeof sig !== 'string') return false;
  const a = Buffer.from(sign(id));
  const b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const audioUrl = (id) => `${config.baseUrl}/audio/${id}.mp3?sig=${sign(id)}`;
