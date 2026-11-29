import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config, root } from './config.js';
import { buildSkillPackage, writeSkillPackage } from './skill-model.js';
import { smapiConfigured, syncModels } from './smapi.js';
import { setPending } from './state.js';
import { cached, dropPlaylistCache, num, pickThumb, searchPlaylists, ytdlp } from './youtube.js';

/**
 * Web-Verwaltung für config/playlists.json.
 * Nur aktiv, wenn ADMIN_PASSWORD gesetzt ist (sonst 404) – die App hängt meist öffentlich am Tunnel.
 */

const COOKIE = 'alexatube_admin';
const SESSION_MS = 30 * 24 * 3600 * 1000;
const sha = (s) => crypto.createHash('sha256').update(s).digest();
const mac = (s) => crypto.createHmac('sha256', sha(`${config.audioSecret}:admin`)).update(s).digest('hex');

function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha(String(a)), sha(String(b)));
}

function issueToken() {
  const exp = String(Date.now() + SESSION_MS);
  return `${exp}.${mac(exp)}`;
}

function validToken(tok) {
  const [exp, sig] = String(tok || '').split('.');
  return !!sig && Number(exp) > Date.now() && safeEqual(sig, mac(exp));
}

function cookieOf(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

/* ---------- Login-Bremse ---------- */

const fails = new Map(); // ip -> { n, until }
const MAX_FAILS = 6;
function locked(ip) {
  const f = fails.get(ip);
  return !!f && f.n >= MAX_FAILS && f.until > Date.now();
}
function noteFail(ip) {
  const f = fails.get(ip);
  const n = f && f.until > Date.now() ? f.n + 1 : 1;
  fails.set(ip, { n, until: Date.now() + 15 * 60 * 1000 });
}

/* ---------- playlists.json ---------- */

const KEY_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LIST_ID_RE = /^[\w-]{10,64}$/;

/** Akzeptiert nur YouTube-Playlist-URLs und gibt die kanonische Form zurück. */
export function canonicalPlaylistUrl(input) {
  let u;
  try {
    u = new URL(String(input).trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  if (u.protocol !== 'https:' || host !== 'youtube.com') return null;
  const id = u.searchParams.get('list');
  return id && LIST_ID_RE.test(id) ? `https://www.youtube.com/playlist?list=${id}` : null;
}

const readRaw = () => JSON.parse(fs.readFileSync(config.playlistsFile, 'utf8'));

function view(raw) {
  const list = Object.entries(raw.playlists || {}).map(([key, p]) => ({
    key,
    name: p.name || key,
    synonyms: p.synonyms || [],
    url: p.url || '',
    thumbnail: p.thumbnail || '',
    count: p.count ?? null,
    seconds: p.seconds ?? null,
  }));
  const def = raw.playlists?.[raw.default] ? raw.default : list[0]?.key || '';
  return { invocationName: raw.invocationName || 'piraten sender', default: def, playlists: list };
}

function normalize(body, previous) {
  if (!body || !Array.isArray(body.playlists)) throw new Error('playlists must be an array');
  if (body.playlists.length > 200) throw new Error('Too many playlists');
  const playlists = {};
  for (const p of body.playlists) {
    const key = String(p?.key || '');
    if (!KEY_RE.test(key) || playlists[key]) throw new Error(`Invalid or duplicate key: ${key}`);
    const url = canonicalPlaylistUrl(p.url);
    if (!url) throw new Error(`"${p?.name || key}": not a YouTube playlist URL`);
    const name = String(p.name || '').trim().slice(0, 60);
    if (!name) throw new Error(`"${key}": name is required`);
    const synonyms = [...new Set((Array.isArray(p.synonyms) ? p.synonyms : []).map((s) => String(s).trim().toLowerCase()).filter(Boolean))].slice(0, 20);
    const entry = { name, synonyms, url };
    const thumb = String(p.thumbnail || '');
    if (/^https:\/\/[\w.-]+\/[^\s"<>]*$/.test(thumb) && thumb.length < 600) entry.thumbnail = thumb;
    for (const f of ['count', 'seconds']) if (Number.isInteger(p[f]) && p[f] >= 0 && p[f] < 1e8) entry[f] = p[f];
    playlists[key] = entry;
  }
  const keys = Object.keys(playlists);
  if (!keys.length) throw new Error('At least one playlist is required');
  const inv = String(body.invocationName || '').trim().toLowerCase();
  return {
    ...previous,
    invocationName: /^[a-zäöüß'. ]{2,50}$/.test(inv) ? inv : previous.invocationName,
    default: playlists[body.default] ? body.default : keys[0],
    playlists,
  };
}

function writeRaw(doc) {
  const file = config.playlistsFile;
  const text = JSON.stringify(doc, null, 2) + '\n';
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (e.code === 'EROFS' || e.code === 'EACCES') throw new Error(`${file} is not writable (${e.code})`);
    fs.writeFileSync(file, text); // z.B. einzelne Datei als Bind-Mount: rename nicht möglich
  }
}

/* ---------- YouTube-Suche ---------- */

const resolvePlaylist = (url) =>
  cached(`r|${url}`, async () => {
    const info = JSON.parse(await ytdlp(['--flat-playlist', '--dump-single-json', url], 150000));
    const entries = (info.entries || []).filter((e) => e && !/^\[(private|deleted) video\]$/i.test(e.title || ''));
    const first = entries[0];
    const seconds = Math.round(entries.reduce((a, e) => a + (num(e.duration) || 0), 0));
    return {
      id: info.id,
      url,
      title: info.title || '',
      channel: info.channel || info.uploader || '',
      count: entries.length || num(info.playlist_count ?? info.n_entries),
      seconds: seconds || null,
      thumbnail: pickThumb(info.thumbnails) || pickThumb(first?.thumbnails) || (first?.id ? `https://i.ytimg.com/vi/${first.id}/hqdefault.jpg` : ''),
    };
  });

/* ---------- Routen ---------- */

export function mountAdmin(app) {
  if (!config.adminPassword) return;
  // Secure-Flag nur, wenn die Anfrage wirklich über HTTPS kam (sonst speichert der Browser das Cookie bei http://<IP>:3000 nicht)
  const isHttps = (req) => req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  // Verwaltung nur über HTTPS (direkt auf dem TLS-Port oder über Tunnel/Proxy mit x-forwarded-proto)
  app.use('/admin', (req, res, next) => {
    if (isHttps(req)) return next();
    if (!config.tlsPort) return res.status(403).send('The web admin is only served over HTTPS.');
    res.redirect(`https://${req.hostname}:${config.tlsPort}${req.originalUrl}`);
  });
  const router = express.Router();
  const api = express.Router();

  api.use(express.json({ limit: '256kb' }));
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.path === '/login' || req.path === '/session') return next();
    if (!validToken(cookieOf(req, COOKIE))) return res.status(401).json({ error: 'unauthorized' });
    next();
  });

  api.get('/session', (req, res) => res.json({ ok: validToken(cookieOf(req, COOKIE)) }));

  api.post('/login', (req, res) => {
    const ip = req.ip || '-';
    if (locked(ip)) return res.status(429).json({ error: 'locked' });
    if (typeof req.body?.password !== 'string' || !safeEqual(req.body.password, config.adminPassword)) {
      noteFail(ip);
      return res.status(401).json({ error: 'wrong' });
    }
    fails.delete(ip);
    res.set('Set-Cookie', `${COOKIE}=${issueToken()}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${isHttps(req) ? '; Secure' : ''}`);
    res.json({ ok: true });
  });

  api.post('/logout', (_req, res) => {
    res.set('Set-Cookie', `${COOKIE}=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0`);
    res.json({ ok: true });
  });

  api.get('/playlists', (_req, res) => {
    try {
      res.json(view(readRaw()));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  api.put('/playlists', async (req, res) => {
    try {
      const previous = readRaw();
      const next = normalize(req.body, previous);
      writeRaw(next);
      const changed = Object.keys(next.playlists).filter((k) => previous.playlists?.[k]?.url !== next.playlists[k].url);
      const removed = Object.keys(previous.playlists || {}).filter((k) => !next.playlists[k]);
      dropPlaylistCache([...changed, ...removed]);
      // Sprachmodell automatisch neu erzeugen (skill-package/); der Import bei Amazon bleibt manuell
      let built = true;
      try {
        console.log('Skill model rebuilt:', writeSkillPackage());
      } catch (e) {
        built = false;
        console.warn('Skill model could not be written:', e.message);
      }
      // Optional: model straight to Amazon (null = not configured)
      let synced = null;
      let syncError;
      if (built && smapiConfigured()) {
        try {
          const r = await syncModels(buildSkillPackage().models);
          synced = true;
          console.log(`Skill model uploaded to Amazon (${r.sent.length} changed, ${r.unchanged.length} unchanged)`);
        } catch (e) {
          synced = false;
          syncError = e.message;
          console.warn('Skill model upload failed:', e.message);
        }
      }
      res.json({ ...view(next), built, synced, ...(syncError ? { syncError } : {}) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // „Auf Echo abspielen“: wird beim nächsten „Alexa, öffne …“ gestartet
  api.post('/queue', (req, res) => {
    try {
      const b = req.body || {};
      if (b.key) {
        if (!readRaw().playlists?.[b.key]) return res.status(400).json({ error: 'unknown playlist' });
        setPending({ key: String(b.key) });
      } else if (b.url) {
        const url = canonicalPlaylistUrl(b.url);
        if (!url) return res.status(400).json({ error: 'not a playlist url' });
        setPending({ url, title: String(b.title || '').slice(0, 100) });
      } else if (b.query) {
        setPending({ query: String(b.query).replace(/\s+/g, ' ').trim().slice(0, 100) });
      } else {
        return res.status(400).json({ error: 'nothing to queue' });
      }
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Interaction model of one locale (for copy & paste into the Alexa Developer Console)
  api.get('/model/:locale', (req, res) => {
    try {
      const model = buildSkillPackage().models[req.params.locale];
      if (!model) return res.status(404).json({ error: 'unknown locale' });
      res.json(model);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  api.get('/search', async (req, res) => {
    const q = String(req.query.q || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!q) return res.status(400).json({ error: 'empty' });
    try {
      res.json({ results: await searchPlaylists(q) });
    } catch (e) {
      res.status(502).json({ error: e.message.split('\n')[0] });
    }
  });

  api.get('/resolve', async (req, res) => {
    const url = canonicalPlaylistUrl(req.query.url);
    if (!url) return res.status(400).json({ error: 'not a playlist url' });
    try {
      res.json(await resolvePlaylist(url));
    } catch (e) {
      res.status(502).json({ error: e.message.split('\n')[0] });
    }
  });

  router.use('/api', api);
  router.use(express.static(path.join(root, 'src/admin'), { index: 'index.html', maxAge: 0 }));
  app.use('/admin', router);
}
