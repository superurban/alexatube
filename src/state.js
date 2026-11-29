import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

/**
 * Wiedergabezustand pro Alexa-Nutzer (userId):
 * { kind, playlist, name, order: [{id,title}], index, offsetMs, shuffle, loop, fails }
 * Außerdem: `${userId}#recent` = zuletzt gesuchte Begriffe (Dynamic Entities), `pending` = Wunsch aus dem Admin.
 */
const file = path.join(config.dataDir, 'state.json');
let data = {};
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {}

function persist() {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(data));
    fs.renameSync(file + '.tmp', file);
  } catch (e) {
    console.warn('State not writable:', e.message);
  }
}

export const getState = (userId) => data[userId];

/** Letzter Stand je Art ('music' | 'audiobook'), damit „Musik“ / „Hörspiel“ dort weitermachen. */
export const getStateOfKind = (userId, kind) => data[`${userId}#${kind}`];

export function saveState(userId, state) {
  data[userId] = state;
  if (state.kind) data[`${userId}#${state.kind}`] = state;
  persist();
}

/* ---------- zuletzt gesucht ---------- */

const RECENT_MAX = 25;
export const getRecent = (userId) => data[`${userId}#recent`] || [];

export function addRecent(userId, query) {
  const q = String(query).replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!q) return;
  data[`${userId}#recent`] = [q, ...getRecent(userId).filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, RECENT_MAX);
  persist();
}

/* ---------- Wunsch aus dem Admin („Auf Echo abspielen“) ---------- */

const PENDING_MS = 12 * 3600 * 1000;

/** item: { key } | { url, title } | { query } – wird beim nächsten „Alexa, öffne …“ gespielt. */
export function setPending(item) {
  data.pending = { ...item, at: Date.now() };
  persist();
}

/** Holt und löscht den Wunsch (nur wenn jünger als 12 h). */
export function takePending() {
  const p = data.pending;
  if (!p) return null;
  delete data.pending;
  persist();
  return Date.now() - p.at < PENDING_MS ? p : null;
}
