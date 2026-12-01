import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const env = process.env;
const abs = (p, fallback) => path.resolve(root, p || fallback);

export const config = {
  port: Number(env.PORT) || 3000,
  /** Public HTTPS base URL, e.g. https://alexa.example.com */
  baseUrl: (env.BASE_URL || '').replace(/\/+$/, ''),
  /** Alexa-Skill-ID (amzn1.ask.skill...). Wenn gesetzt, werden fremde Skills abgelehnt. */
  skillId: env.SKILL_ID || '',
  /** Geheimnis zum Signieren der Audio-URLs */
  audioSecret: env.AUDIO_SECRET || '',
  /** Nur zum lokalen Testen auf "false" setzen! */
  verifyAlexa: env.ALEXA_VERIFY !== 'false',
  cacheDir: abs(env.CACHE_DIR, 'cache'),
  dataDir: abs(env.DATA_DIR, 'data'),
  cacheMaxBytes: (Number(env.CACHE_MAX_MB) || 4000) * 1024 * 1024,
  ytdlp: env.YTDLP_BIN || 'yt-dlp',
  ffmpeg: env.FFMPEG_BIN || 'ffmpeg',
  /** Optional: YouTube Data API v3 key. Makes voice searches ~10x faster than yt-dlp (fallback without key). */
  youtubeApiKey: env.YOUTUBE_API_KEY || '',
  youtubeApiUrl: (env.YOUTUBE_API_URL || 'https://www.googleapis.com/youtube/v3').replace(/\/+$/, ''),
  // yt-dlp needs a JS runtime for YouTube; Node is available anyway.
  ytdlpArgs: (env.YTDLP_ARGS ?? '--js-runtimes node').split(/\s+/).filter(Boolean),
  cookiesFile: env.YTDLP_COOKIES || '',
  autoUpdate: env.YTDLP_AUTO_UPDATE !== 'false',
  playlistsFile: abs(env.PLAYLISTS_FILE, 'config/playlists.json'),
  /** Passwort für die Web-Verwaltung (/admin). Leer = Verwaltung deaktiviert. */
  adminPassword: env.ADMIN_PASSWORD || '',
  /** HTTPS-Port für die Web-Verwaltung (0 = aus). Zertifikat: TLS_CERT/TLS_KEY oder selbstsigniert. */
  tlsPort: env.TLS_PORT === undefined ? 3443 : Number(env.TLS_PORT) || 0,
  tlsCert: env.TLS_CERT || '',
  tlsKey: env.TLS_KEY || '',
  /** Zielordner für das generierte skill-package/ (ASK-CLI-Layout) */
  skillOut: abs(env.SKILL_OUT, 'skill-package'),
  bitrate: env.AUDIO_BITRATE || '160K',
  /** Optional: Sprachmodell automatisch zu Amazon hochladen (SMAPI). Zusammen mit SKILL_ID. */
  askClientId: env.ASK_CLIENT_ID || '',
  askClientSecret: env.ASK_CLIENT_SECRET || '',
  askRefreshToken: env.ASK_REFRESH_TOKEN || '',
};

/**
 * Re-reads config/playlists.json on every call (changes apply without restart).
 * Format: { "invocationName": "piraten sender", "default": "sport", "playlists": { "sport": { "name": "Sport", "synonyms": [], "url": "..." } } }
 */
export function getPlaylists() {
  const raw = JSON.parse(fs.readFileSync(config.playlistsFile, 'utf8'));
  const playlists = {};
  for (const [key, p] of Object.entries(raw.playlists || {})) {
    if (!p?.url) throw new Error(`Playlist "${key}" has no url`);
    playlists[key] = { name: p.name || key, synonyms: p.synonyms || [], url: p.url };
  }
  const keys = Object.keys(playlists);
  if (!keys.length) throw new Error('No playlists in ' + config.playlistsFile);
  const def = playlists[raw.default] ? raw.default : keys[0];
  // Skill invocation name: env INVOCATION_NAME > "invocationName" in config > "piraten sender"
  const invocationName = String(env.INVOCATION_NAME || raw.invocationName || 'piraten sender').trim().toLowerCase();
  return { default: def, invocationName, playlists };
}
