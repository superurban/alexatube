import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config, getPlaylists } from './config.js';
import { apiEnabled, apiPlaylist, apiSearchPlaylists, apiSearchVideos } from './ytapi.js';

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

/**
 * Lädt eine beliebige Playlist per URL (ohne Konfiguration), z.B. ein Suchtreffer → { title, tracks }.
 * Memoised (also while running), so a retry after a slow answer picks up the same result.
 */
export const loadPlaylistByUrl = (url) =>
  cached(`pl|${url}`, async () => {
    const listId = /[?&]list=([\w-]+)/.exec(url)?.[1];
    if (apiEnabled() && listId) {
      try {
        const r = await apiPlaylist(listId);
        if (r.tracks.length) return r;
      } catch (e) {
        console.warn('YouTube API (playlist), using yt-dlp:', e.message);
      }
    }
    // only the first 200 entries: long playlists would otherwise take far too long
    const info = JSON.parse(await ytdlp(['--flat-playlist', '--dump-single-json', '--playlist-end', '200', url], 150000));
    const tracks = parseTracks(info);
    if (!tracks.length) throw new Error('Playlist contains no playable videos');
    return { title: info.title || '', tracks };
  });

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

/** Musik: keine Shorts und keine Stunden-Mixe, solange noch genug Treffer übrig bleiben. */
const MUSIC_SECONDS = [45, 15 * 60];
const inRange = (e) => e.duration == null || (e.duration >= MUSIC_SECONDS[0] && e.duration <= MUSIC_SECONDS[1]);

/** Raw video search → yt-dlp-like entries; Data API if configured, else yt-dlp (ytsearchN:). */
async function searchVideos(q, count, locale) {
  if (apiEnabled()) {
    try {
      return await apiSearchVideos(q, { max: Math.min(count, 50), locale });
    } catch (e) {
      console.warn('YouTube API (search), using yt-dlp:', e.message);
    }
  }
  const out = await ytdlp(['--flat-playlist', '--dump-single-json', `ytsearch${count}:${q}`], 60000);
  return JSON.parse(out).entries || [];
}

/**
 * YouTube-Suche → [{id,title}]. kind 'music' filtert nach Länge.
 * Memoised including the running search: a voice request that hit its time limit can be retried and gets the result.
 */
export function searchTracks(query, kind = 'music', locale) {
  const q = String(query).replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) return Promise.reject(new Error('Empty search query'));
  return cached(`t|${kind}|${q.toLowerCase()}`, async () => {
    const found = (await searchVideos(q, SEARCH_COUNT, locale)).filter((e) => e && isVideoId(e.id) && e.live_status !== 'is_live');
    const fit = kind === 'music' ? found.filter(inRange) : found;
    const tracks = (fit.length >= 3 || !found.length ? fit : found).map((e) => ({ id: e.id, title: e.title || e.id }));
    if (!tracks.length) throw new Error('No results');
    return tracks;
  });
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
    if (apiEnabled()) {
      try {
        return await apiSearchPlaylists(q);
      } catch (e) {
        console.warn('YouTube API (playlists), using yt-dlp:', e.message);
      }
    }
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
const EPISODE_RE = /(?:(?<![\p{L}\p{N}])(?:folge|episode|episodio|épisode|ep\.?|teil|part|nr\.?|no\.?)|#)\s*(\d{1,4})\b/iu;
// "Die drei ???" is spoken (and transcribed) as "die drei Fragezeichen", "Die drei !!!" as "Ausrufezeichen"
const normTitle = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\?{3}/g, ' fragezeichen ')
    .replace(/!{3}/g, ' ausrufezeichen ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Episode number from a video title: "Folge 125", "#125", "Ep. 7" or a number right after the series name. */
export function episodeNumber(title, series) {
  const m = EPISODE_RE.exec(title || '');
  if (m) return Number(m[1]);
  const t = normTitle(title);
  const s = normTitle(series);
  if (s && t.startsWith(s)) {
    const n = /^\s*(\d{1,4})\b/.exec(t.slice(s.length));
    if (n) return Number(n[1]);
  }
  return null;
}

/** Does the title belong to the series? Most of the series' words must appear (ASR may drop or bend one). */
export function mentionsSeries(title, series) {
  const t = new Set(normTitle(title).split(' '));
  const words = normTitle(series).split(' ').filter((w) => w.length > 2);
  if (!words.length) return true;
  const hits = words.filter((w) => t.has(w)).length;
  return hits / words.length >= 0.6;
}

/**
 * Sucht die Folgen einer Hörspielserie auf YouTube und liest die Folgennummer aus dem Titel.
 * Liefert [{id,title,num}] aufsteigend nach Nummer (eine Folge pro Nummer). Memoised like searchTracks.
 */
export function searchEpisodes(series, word = 'Folge', locale) {
  const q = String(series).replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!q) return Promise.reject(new Error('Empty series name'));
  return cached(`e|${q.toLowerCase()}|${word}`, async () => {
    const entries = await searchVideos(`${q} ${word}`, EPISODE_SEARCH_COUNT, locale);
    const byNum = new Map();
    for (const e of entries) {
      if (!e || !isVideoId(e.id) || e.live_status === 'is_live') continue;
      const num = episodeNumber(e.title, q);
      if (num == null || !mentionsSeries(e.title, q)) continue;
      if (!byNum.has(num)) byNum.set(num, { id: e.id, title: e.title, num });
    }
    return [...byNum.values()].sort((a, b) => a.num - b.num);
  });
}

/* ---------- Audio-Download (streamend) ---------- */

export const audioFile = (id) => path.join(config.cacheDir, `${id}.mp3`);

let active = 0;
const waiters = [];
const MAX_PARALLEL = 3;
async function acquire() {
  if (active >= MAX_PARALLEL) await new Promise((r) => waiters.push(r));
  active++;
}
function release() {
  active--;
  waiters.shift()?.();
}

/**
 * Running downloads: id -> job. yt-dlp writes the raw audio to stdout, ffmpeg converts it to MP3 on the fly into
 * `<id>.mp3.part`. Readers (the /audio endpoint) can follow the growing file, so the Echo starts playing after a
 * few seconds instead of waiting for the whole download (hour-long audio dramas used to time out).
 * job: { part, size, done, error, ev, promise, started }
 */
const jobs = new Map();
const DOWNLOAD_TIMEOUT = 20 * 60 * 1000;

function touch(file) {
  const now = new Date();
  fsp.utimes(file, now, now).catch(() => {});
}

function runPipeline(id, job) {
  return new Promise((resolve, reject) => {
    const args = [...config.ytdlpArgs, '--no-warnings'];
    if (config.cookiesFile) args.push('--cookies', config.cookiesFile);
    args.push('-f', 'bestaudio/best', '--no-playlist', '--no-progress', '-o', '-', `https://www.youtube.com/watch?v=${id}`);
    const dl = spawn(config.ytdlp, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const ff = spawn(
      config.ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-map', '0:a:0', '-c:a', 'libmp3lame', '-b:a', config.bitrate.toLowerCase(), '-f', 'mp3', 'pipe:1'],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let stderr = '';
    const keep = (d) => (stderr = (stderr + d).slice(-2000));
    dl.stderr.on('data', keep);
    ff.stderr.on('data', keep);
    dl.stdout.pipe(ff.stdin);
    ff.stdin.on('error', () => {}); // ffmpeg exits early → EPIPE; reported via exit code

    const out = fs.createWriteStream(null, { fd: fs.openSync(job.part, 'w') });
    ff.stdout.on('data', (chunk) => {
      out.write(chunk, () => {
        job.size += chunk.length;
        job.ev.emit('progress');
      });
    });

    const timer = setTimeout(() => {
      keep('\ntimeout');
      dl.kill('SIGKILL');
      ff.kill('SIGKILL');
    }, DOWNLOAD_TIMEOUT);
    let dlCode = null;
    let dlErr = null;
    dl.on('error', (e) => (dlErr = e));
    dl.on('close', (code) => (dlCode = code));
    ff.on('error', (e) => {
      clearTimeout(timer);
      dl.kill('SIGKILL');
      out.end();
      reject(e);
    });
    ff.on('close', (code) => {
      clearTimeout(timer);
      // wait until yt-dlp has exited too, then flush the file
      const finish = () =>
        out.end(() => {
          if (dlErr) return reject(dlErr);
          if (code !== 0 || dlCode !== 0 || job.size === 0) {
            return reject(new Error(`download failed (yt-dlp ${dlCode}, ffmpeg ${code})\n${stderr}`));
          }
          resolve();
        });
      if (dlCode !== null || dlErr) finish();
      else dl.once('close', finish);
    });
  });
}

function startJob(id) {
  const file = audioFile(id);
  const job = { part: `${file}.part`, size: 0, done: false, error: null, ev: new EventEmitter() };
  job.ev.setMaxListeners(50);
  job.started = new Promise((res, rej) => {
    job.ev.once('progress', () => (job.error ? rej(job.error) : res(file)));
  });
  job.started.catch(() => {});
  job.promise = (async () => {
    await acquire();
    try {
      await fsp.mkdir(config.cacheDir, { recursive: true });
      console.log('Lade', id);
      await runPipeline(id, job);
      await fsp.rename(job.part, file);
      job.done = true;
      pruneCache().catch(() => {});
      return file;
    } catch (e) {
      job.error = e;
      await fsp.unlink(job.part).catch(() => {});
      throw e;
    } finally {
      release();
      job.ev.emit('progress');
      jobs.delete(id);
    }
  })();
  job.promise.catch((e) => console.warn(`Download ${id} fehlgeschlagen:`, e.message.split('\n').slice(0, 3).join(' | ')));
  jobs.set(id, job);
  return job;
}

/**
 * Starts the download if needed. → { file } when the MP3 is complete, else { job } of the running download.
 */
export function audioSource(id) {
  if (!isVideoId(id)) throw new Error('Invalid video ID');
  const file = audioFile(id);
  if (fs.existsSync(file)) {
    touch(file);
    return { file };
  }
  return { job: jobs.get(id) || startJob(id) };
}

/** Promise for the complete MP3 file. Memoises running downloads. */
export function ensureAudio(id) {
  try {
    const s = audioSource(id);
    return s.file ? Promise.resolve(s.file) : s.job.promise;
  } catch (e) {
    return Promise.reject(e);
  }
}

/** Resolves as soon as the first audio bytes exist (or the file is complete), rejects if the download fails. */
export function audioStarted(id) {
  try {
    const s = audioSource(id);
    if (s.file) return Promise.resolve(s.file);
    return s.job.size > 0 ? Promise.resolve(s.job.part) : s.job.started;
  } catch (e) {
    return Promise.reject(e);
  }
}

/** Streams a running download to `res` while it grows; ends when the download completes. */
export async function streamJob(job, res) {
  const fh = await fsp.open(job.part, 'r');
  let pos = 0;
  let busy = false;
  let closed = false;
  const buf = Buffer.alloc(64 * 1024);
  const cleanup = () => {
    if (closed) return;
    closed = true;
    job.ev.off('progress', pump);
    fh.close().catch(() => {});
  };
  async function pump() {
    if (busy || closed) return;
    busy = true;
    try {
      while (!closed && pos < job.size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, job.size - pos), pos);
        if (!bytesRead) break;
        pos += bytesRead;
        if (!res.write(Buffer.from(buf.subarray(0, bytesRead)))) {
          await new Promise((r) => {
            res.once('drain', r);
            res.once('close', r);
          });
        }
      }
      if (closed) return;
      if (job.error) {
        res.destroy();
        cleanup();
      } else if (job.done && pos >= job.size) {
        res.end();
        cleanup();
      }
    } catch {
      res.destroy();
      cleanup();
    } finally {
      busy = false;
    }
  }
  res.on('close', cleanup);
  job.ev.on('progress', pump);
  pump();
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
