import Alexa from 'ask-sdk-core';
import { config, getPlaylists } from './config.js';
import { strings } from './i18n.js';
import { parseRequest } from './query.js';
import { addRecent, getRecent, getState, getStateOfKind, saveState, takePending } from './state.js';
import { audioStarted, audioUrl, getTracks, loadPlaylistByUrl, searchEpisodes, searchPlaylists, searchTracks } from './youtube.js';

/**
 * Alexa drops a response after 8 s ("Problem mit der Antwort des Skills"). Every request gets this budget from its
 * start; searches and downloads are cut off in time, and slow work continues in the background for a retry.
 */
const BUDGET_MS = 6500;
/** Longest wait for the first audio bytes of a track before handing the URL to Alexa anyway. */
const START_WAIT_MS = 3000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Text for SSML: titles from YouTube often contain & or <. */
const esc = (s) => String(s).slice(0, 90).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Strings for the locale of the current request. */
const locale = (h) => h.requestEnvelope.request?.locale;
const T = (h) => strings(locale(h));
const userId = (h) => h.requestEnvelope.context.System.user.userId;
const reqType = (h) => Alexa.getRequestType(h.requestEnvelope);
const intentName = (h) => (reqType(h) === 'IntentRequest' ? Alexa.getIntentName(h.requestEnvelope) : null);
const slotValue = (h, name) => Alexa.getSlotValue(h.requestEnvelope, name);

/** Handler for request types and/or intent names. */
const on = (names, handle) => ({
  canHandle: (h) => names.includes(reqType(h)) || names.includes(intentName(h)),
  handle,
});

/** Speech output only for voice commands – buttons/remote (PlaybackController) must not speak. */
const isVoice = (h) => !/^(PlaybackController|AudioPlayer)\./.test(reqType(h));
function say(h, text) {
  const rb = h.responseBuilder;
  if (text && isVoice(h)) rb.speak(text);
  return rb;
}

/* ---------- time budget ---------- */

const left = (h) => (h.deadline ?? Date.now() + BUDGET_MS) - Date.now();

class TooSlow extends Error {}

/**
 * Waits for `promise`, but only as long as the budget allows (keeping `reserve` ms for what follows).
 * Throws TooSlow otherwise; the promise keeps running and its (memoised) result is there for a retry.
 * If it takes longer than a moment, Alexa says `progress` meanwhile (progressive response).
 */
async function within(h, promise, { reserve = 2000, progress } = {}) {
  const ms = left(h) - reserve;
  let timer;
  let hint;
  if (progress) hint = setTimeout(() => progressive(h, progress), 700);
  try {
    return await Promise.race([
      promise,
      new Promise((_, rej) => (timer = setTimeout(() => rej(new TooSlow()), Math.max(ms, 0)))),
    ]);
  } finally {
    clearTimeout(timer);
    clearTimeout(hint);
  }
}

/** "Einen Moment …" while a search runs. Fire and forget: never delays or breaks the actual response. */
function progressive(h, text) {
  const sys = h.requestEnvelope.context?.System;
  const requestId = h.requestEnvelope.request?.requestId;
  if (!sys?.apiEndpoint || !sys?.apiAccessToken || !requestId || h.progressiveSent) return;
  h.progressiveSent = true;
  fetch(`${sys.apiEndpoint}/v1/directives`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sys.apiAccessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ header: { requestId }, directive: { type: 'VoicePlayer.Speak', speech: `<speak>${text}</speak>` } }),
    signal: AbortSignal.timeout(2000),
  }).catch(() => {});
}

/* ---------- playlists by name ---------- */

const FILLER = new Set(['die', 'der', 'das', 'playlist', 'playlisten', 'liste', 'lista', 'la', 'le', 'il', 'the', 'a', 'ein', 'eine']);

function lev(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** Spoken text → playlist key (exact name/synonym, or a small typo like "sports" for "sport"), else null. */
function matchPlaylist(text, pls) {
  const v = norm(text);
  if (!v) return null;
  const core = v.split(' ').filter((w) => !FILLER.has(w)).join(' ') || v;
  let best = null;
  let bestD = Infinity;
  for (const [key, p] of Object.entries(pls.playlists)) {
    for (const n of [key, p.name, ...p.synonyms]) {
      const nn = norm(n);
      if (!nn) continue;
      if (nn === v || nn === core) return key;
      const d = lev(nn, core);
      if (d <= (nn.length >= 9 ? 2 : nn.length >= 5 ? 1 : 0) && d < bestD) {
        best = key;
        bestD = d;
      }
    }
  }
  return best;
}

/** Slot → { key } (known playlist) | { query } (recent search from the dynamic entities) | null. */
function resolveThing(slot, pls) {
  const auth = slot?.resolutions?.resolutionsPerAuthority?.find((a) => a.status.code === 'ER_SUCCESS_MATCH');
  const id = auth?.values?.[0]?.value?.id;
  if (id?.startsWith('q:')) return { query: id.slice(2) };
  if (id && pls.playlists[id]) return { key: id };
  const key = matchPlaylist(slot?.value, pls);
  return key ? { key } : null;
}

/* ---------- queue + playback ---------- */

/** Index des Nachbartitels (mit Loop-Umbruch) oder null. */
function neighbor(st, i, delta) {
  const n = st.order.length;
  const j = i + delta;
  if (j >= 0 && j < n) return j;
  return st.loop ? (j + n) % n : null;
}

/**
 * Starts the download and waits briefly for the first audio bytes; skips tracks that cannot be loaded.
 * The /audio endpoint streams while downloading, so Alexa does not need the complete file.
 * Returns the playable index or null.
 */
async function prepare(h, st, from) {
  let i = from;
  for (let tries = 0; tries < 3 && i != null; tries++) {
    const ms = Math.min(START_WAIT_MS, left(h) - 500);
    if (ms <= 0) return i; // out of time: let Alexa try it
    const r = await Promise.race([
      audioStarted(st.order[i].id).then(() => 'ok', () => 'fail'),
      sleep(ms).then(() => 'slow'),
    ]);
    if (r !== 'fail') return i;
    i = neighbor(st, i, 1);
  }
  return null;
}

function prefetchNext(st, i) {
  const n = neighbor(st, i, 1);
  if (n != null) audioStarted(st.order[n].id).catch(() => {});
}

function playDirective(rb, st, i, { offset = 0, behavior = 'REPLACE_ALL', prevToken } = {}) {
  const t = st.order[i];
  rb.addAudioPlayerPlayDirective(behavior, audioUrl(t.id), t.id, offset, prevToken, {
    title: t.title,
    subtitle: st.name,
  });
}

/** Spielt Titel i ab (ersetzt die laufende Wiedergabe). */
async function startAt(h, st, i, speech, offset = 0) {
  const j = await prepare(h, st, i);
  if (j == null) {
    return say(h, T(h).trackFailed).addAudioPlayerStopDirective().getResponse();
  }
  st.index = j;
  st.offsetMs = j === i ? offset : 0;
  saveState(userId(h), st);
  prefetchNext(st, j);
  if (h.requestEnvelope.session) h.attributesManager.setSessionAttributes({});
  // speech may depend on the track actually played (the first one may have been skipped)
  const rb = say(h, typeof speech === 'function' ? speech(st.order[j]) : speech);
  playDirective(rb, st, j, { offset: st.offsetMs });
  return rb.getResponse();
}

/* ---------- dialog helpers ---------- */

const session = (h) => h.attributesManager.getSessionAttributes();
const awaiting = (h) => session(h).awaiting;

/** Stellt eine Frage und merkt sich im Session-Attribut, worauf die nächste Antwort gehört. */
function ask(h, speech, attrs, reprompt = speech) {
  h.attributesManager.setSessionAttributes(attrs);
  return h.responseBuilder.speak(speech).reprompt(reprompt).withShouldEndSession(false).getResponse();
}

const askKind = (h, prefix = '') => ask(h, T(h).askKind(prefix), { awaiting: 'kind' }, T(h).askKindReprompt);
const askMusic = (h) => ask(h, T(h).askMusic, { awaiting: 'music' }, T(h).askMusicReprompt);
const askSeries = (h) => ask(h, T(h).askSeries, { awaiting: 'series' }, T(h).askSeriesReprompt);

/** The search did not finish in time. It keeps running; "ja" repeats the action and gets the cached result. */
const tooSlow = (h, action, what) =>
  ask(h, T(h).stillSearching(esc(what)), { awaiting: 'retry', retry: action }, T(h).retryReprompt);

const noState = (h) => say(h, T(h).nothingPlaying).getResponse();

/* ---------- starting things ---------- */

async function startPlaylist(h, key, shuffle) {
  const pl = getPlaylists().playlists[key];
  let tracks;
  try {
    tracks = await within(h, getTracks(key), { progress: T(h).loading(esc(pl.name)) });
  } catch (e) {
    if (e instanceof TooSlow) return tooSlow(h, { do: 'playlist', key, shuffle }, pl.name);
    console.error('Playlist laden:', e.message);
    return say(h, T(h).playlistFailed(esc(pl.name))).getResponse();
  }
  const prev = getState(userId(h));
  const sh = shuffle ?? prev?.shuffle ?? false;
  const st = {
    kind: 'music',
    playlist: key,
    name: pl.name,
    order: sh ? shuffled(tracks) : tracks,
    index: 0,
    offsetMs: 0,
    shuffle: sh,
    loop: prev?.loop ?? false,
    fails: 0,
  };
  return startAt(h, st, 0, T(h).playing(esc(pl.name), sh));
}

const SEARCH_KEY = 'search';
/** Original track list of the current queue (needed to undo shuffle for searches). */
const baseTracks = async (st) => (st.playlist === SEARCH_KEY ? st.base : getTracks(st.playlist));

/** Startet eine Warteschlange aus beliebigen Titeln (Suche, Hörspielfolgen). */
function startQueue(h, { kind = 'music', name, base, order, shuffle, speech, series }) {
  const prev = getState(userId(h));
  const sh = shuffle ?? prev?.shuffle ?? false;
  const st = {
    kind,
    playlist: SEARCH_KEY,
    name,
    base,
    order: order ?? (sh ? shuffled(base) : base),
    index: 0,
    offsetMs: 0,
    shuffle: sh,
    loop: prev?.loop ?? false,
    fails: 0,
    ...(series ? { series } : {}),
  };
  return startAt(h, st, 0, speech);
}

async function startSearch(h, query, kind = 'music', shuffle) {
  let tracks;
  try {
    tracks = await within(h, searchTracks(query, kind, locale(h)), { progress: T(h).searching(esc(query)) });
  } catch (e) {
    if (e instanceof TooSlow) return tooSlow(h, { do: 'search', q: query, kind, shuffle }, query);
    console.error('Suche:', e.message.split('\n')[0]);
    // Music: keep the conversation open instead of a dead end
    if (kind === 'music') return ask(h, T(h).nothingFoundAsk(esc(query)), { awaiting: 'music' }, T(h).askMusicReprompt);
    return say(h, T(h).nothingFound(esc(query))).getResponse();
  }
  if (kind === 'music') addRecent(userId(h), query);
  // Naming the first hit lets the user notice a misheard request ("Alexa, next" skips it, "Nummer 3" picks another)
  const order = shuffle ? shuffled(tracks) : tracks;
  return startQueue(h, { kind, name: T(h).searchName(query), base: tracks, order, shuffle, speech: (t) => T(h).playingResults(esc(query), esc(t.title)) });
}

/** Searches YouTube playlists and plays the best hit; falls back to a plain track search. */
async function startPlaylistSearch(h, query, shuffle) {
  const q = String(query).replace(/\s+/g, ' ').trim();
  try {
    const progress = T(h).searching(esc(q));
    const hit = (await within(h, searchPlaylists(q), { reserve: 3000, progress })).find((p) => p.count == null || p.count >= 3);
    if (hit) {
      const { title, tracks } = await within(h, loadPlaylistByUrl(hit.url), { progress });
      const name = title || hit.title;
      addRecent(userId(h), q);
      return startQueue(h, { name, base: tracks, shuffle, speech: T(h).playingFoundPlaylist(esc(name)) });
    }
  } catch (e) {
    if (e instanceof TooSlow) return tooSlow(h, { do: 'playlistSearch', q, shuffle }, q);
    console.warn('Playlist-Suche:', e.message.split('\n')[0]);
  }
  return startSearch(h, q, 'music', shuffle);
}

/* ---------- audio dramas ---------- */

const SUGGESTIONS = 5;

/** Episodes of a series, within the time budget (TooSlow otherwise). */
const episodesOf = (h, series) =>
  within(h, searchEpisodes(series, T(h).episodeWord, locale(h)), { progress: T(h).searching(esc(series)) });

/** Fragt nach der Folge und schlägt SUGGESTIONS zufällige vor. */
async function askEpisode(h, series, prefix = '') {
  let episodes;
  try {
    episodes = await episodesOf(h, series);
  } catch (e) {
    if (e instanceof TooSlow) return tooSlow(h, { do: 'episodes', series }, series);
    console.error('Folgen suchen:', e.message.split('\n')[0]);
    return ask(h, T(h).seriesNotFound(esc(series)), { awaiting: 'series' });
  }
  if (!episodes.length) {
    // keine nummerierten Folgen gefunden → ganz normale Suche
    return startSearch(h, series, 'audiobook');
  }
  const picks = shuffled(episodes).slice(0, SUGGESTIONS).sort((a, b) => a.num - b.num);
  const list = picks.map((e) => T(h).episodeLabel(e.num)).join(', ');
  return ask(h, T(h).askEpisode(prefix, esc(series), list), { awaiting: 'episode', series }, T(h).askEpisodeReprompt);
}

function playEpisode(h, series, episodes, idx) {
  const e = episodes[idx];
  return startQueue(h, {
    kind: 'audiobook',
    name: T(h).episodeName(series, e.num),
    base: episodes,
    order: episodes.slice(idx),
    shuffle: false, // Hörspielfolgen laufen der Reihe nach
    speech: T(h).playingEpisode(esc(series), e.num),
    series,
  });
}

/** "Die drei Fragezeichen Folge 12" → plays it directly, or offers other episodes. */
async function playEpisodeNumber(h, series, num) {
  let episodes;
  try {
    episodes = await episodesOf(h, series);
  } catch (e) {
    if (e instanceof TooSlow) return tooSlow(h, { do: 'episodes', series, episode: num }, series);
    return askSeries(h);
  }
  const idx = episodes.findIndex((e) => e.num === num);
  if (idx < 0) {
    if (!episodes.length) return startSearch(h, `${series} ${T(h).episodeWord} ${num}`, 'audiobook');
    return askEpisode(h, series, T(h).episodeNotFound(num));
  }
  return playEpisode(h, series, episodes, idx);
}

async function randomEpisode(h, series) {
  let episodes;
  try {
    episodes = await episodesOf(h, series);
  } catch (e) {
    if (e instanceof TooSlow) return tooSlow(h, { do: 'episodes', series, random: true }, series);
    return askSeries(h);
  }
  if (!episodes.length) return askSeries(h);
  return playEpisode(h, series, episodes, Math.floor(Math.random() * episodes.length));
}

/* ---------- picking by number ---------- */

/** "Nummer 3": jumps to result/track 3 of the current queue, or episode 3 of the current audio drama. */
async function pickNumber(h, n) {
  const st = getState(userId(h));
  if (!st) return noState(h);
  if (st.kind === 'audiobook' && st.series) return playEpisodeNumber(h, st.series, n);
  let base;
  try {
    base = await within(h, baseTracks(st));
  } catch {
    base = st.base || st.order;
  }
  if (!Number.isInteger(n) || n < 1 || n > base.length) {
    return say(h, T(h).numberNotFound(n, base.length)).getResponse();
  }
  const t = base[n - 1];
  st.order = st.shuffle ? [t, ...shuffled(base.filter((x) => x.id !== t.id))] : base;
  const idx = st.shuffle ? 0 : n - 1;
  return startAt(h, st, idx, T(h).playingNumber(n, esc(t.title)));
}

/* ---------- one entry point for everything spoken ---------- */

/** Kontext aus dem offenen Dialog als Vorgabe für die Auswertung. */
function dialogHint(h) {
  switch (awaiting(h)) {
    case 'series':
      return { kind: 'audiobook' };
    case 'music':
      return { kind: 'music' };
    default:
      return {};
  }
}

/** Weiter mit dem letzten Stand dieser Art, sonst nachfragen. */
function resumeKind(h, kind) {
  const st = getStateOfKind(userId(h), kind);
  if (st) return resume(h, st, T(h).resumeShort);
  return kind === 'audiobook' ? askSeries(h) : askMusic(h);
}

/**
 * Free spoken text → action. The intent only contributes a hint ({ kind, playlist, shuffle, search }); keywords in
 * the text win, so a request lands in the same place whichever of the similar intents Alexa picked.
 */
function handleRequest(h, text, hint = {}) {
  const p = parseRequest(text, locale(h));
  const kind = p.kind ?? hint.kind ?? null;
  const shuffle = p.shuffle || hint.shuffle ? true : undefined;
  const pls = getPlaylists();

  if (p.pick != null) {
    if (awaiting(h) === 'episode') return playEpisodeNumber(h, session(h).series, p.pick);
    return pickNumber(h, p.pick);
  }
  if (kind === 'audiobook') {
    if (!p.q) return resumeKind(h, 'audiobook');
    return p.episode != null ? playEpisodeNumber(h, p.q, p.episode) : askEpisode(h, p.q);
  }
  if (!p.q) {
    if (p.playlist || hint.playlist) return startPlaylist(h, pls.default, shuffle);
    return resumeKind(h, 'music');
  }
  // own playlists first (also if their name itself contains a keyword)
  if (!hint.search) {
    const key = matchPlaylist(text, pls) || matchPlaylist(p.q, pls);
    if (key) return startPlaylist(h, key, shuffle);
  }
  if (p.playlist || hint.playlist) return startPlaylistSearch(h, p.q, shuffle);
  return startSearch(h, p.q, 'music', shuffle);
}

/** Repeats an action that ran out of time (session attribute `retry`). */
function runAction(h, a) {
  switch (a?.do) {
    case 'search':
      return startSearch(h, a.q, a.kind, a.shuffle ?? undefined);
    case 'playlistSearch':
      return startPlaylistSearch(h, a.q, a.shuffle ?? undefined);
    case 'playlist':
      return startPlaylist(h, a.key, a.shuffle ?? undefined);
    case 'episodes':
      if (a.random) return randomEpisode(h, a.series);
      return a.episode != null ? playEpisodeNumber(h, a.series, a.episode) : askEpisode(h, a.series);
    default:
      return askKind(h);
  }
}

/** Wunsch aus dem Admin („Auf Echo abspielen“). */
async function playPending(h, p) {
  if (p.key && getPlaylists().playlists[p.key]) return startPlaylist(h, p.key);
  if (p.url) {
    try {
      const { title, tracks } = await within(h, loadPlaylistByUrl(p.url));
      const name = title || p.title || 'Playlist';
      return startQueue(h, { name, base: tracks, speech: T(h).playing(esc(name), false) });
    } catch (e) {
      console.error('Wunsch laden:', e.message.split('\n')[0]);
      return say(h, T(h).playlistFailed(esc(p.title || 'Playlist'))).getResponse();
    }
  }
  if (p.query) return handleRequest(h, p.query);
  return askKind(h, T(h).welcome);
}

/* ---------------- Handler ---------------- */

/** Macht mit dem gemerkten Stand weiter (Titel + Position). */
function resume(h, st, prefix) {
  return startAt(h, st, st.index, `${prefix} ${esc(st.name)}.`, st.offsetMs);
}

const Launch = on(['LaunchRequest'], (h) => {
  const pending = takePending();
  if (pending) return playPending(h, pending);
  const st = getState(userId(h));
  // Sitzung offen halten und fragen: so kann man gleich eine andere Playlist/Suche nennen, ohne den Skill-Namen zu wiederholen
  return st
    ? ask(h, T(h).launchAsk(esc(st.name)), { awaiting: 'launch' }, T(h).launchReprompt)
    : askKind(h, T(h).welcome);
});

/** „Musik“ → letzte Musik weiterspielen; „Musik Parcels“ → direkt Parcels. */
const PlayMusic = on(['PlayMusicIntent'], (h) => {
  const query = slotValue(h, 'query');
  return query ? handleRequest(h, query, { kind: 'music' }) : resumeKind(h, 'music');
});

/** „Hörspiel“ → letztes Hörspiel weiter; „Hörspiel <Serie>“ → Folge erfragen; „… Folge 12“ → direkt. */
const PlayAudiobook = on(['PlayAudiobookIntent'], (h) => {
  const series = slotValue(h, 'series');
  return series ? handleRequest(h, series, { kind: 'audiobook' }) : resumeKind(h, 'audiobook');
});

const NewChoice = on(['NewChoiceIntent'], (h) => askKind(h));

/** Freie Antwort auf „Was möchtest du hören?“ bzw. „Welches Hörspiel?“. */
const Choose = on(['ChooseIntent'], (h) => {
  const query = slotValue(h, 'query');
  return query ? handleRequest(h, query, dialogHint(h)) : askKind(h);
});

/** A number: episode in the episode dialog, otherwise result/track/episode N of what is playing. */
const PickNumber = on(['EpisodeIntent'], (h) => {
  const num = Number(slotValue(h, 'number'));
  if (!Number.isFinite(num)) return awaiting(h) === 'episode' ? ask(h, T(h).misheardEpisode, session(h)) : askKind(h, T(h).misheard);
  if (awaiting(h) === 'episode') return playEpisodeNumber(h, session(h).series, num);
  return pickNumber(h, num);
});

const inEpisodeDialog = (h) => awaiting(h) === 'episode';

const RandomEpisode = {
  canHandle: (h) => inEpisodeDialog(h) && ['RandomEpisodeIntent', 'AMAZON.ShuffleOnIntent'].includes(intentName(h)),
  handle: (h) => randomEpisode(h, session(h).series),
};

const MoreEpisodes = {
  canHandle: (h) => inEpisodeDialog(h) && intentName(h) === 'MoreEpisodesIntent',
  handle: (h) => askEpisode(h, session(h).series),
};

const PlayPlaylist = on(['PlayPlaylistIntent', 'PlayShuffledIntent'], (h) => {
  const pls = getPlaylists();
  const slot = Alexa.getSlot(h.requestEnvelope, 'playlist');
  const shuffled = intentName(h) === 'PlayShuffledIntent';
  const shuffle = shuffled ? true : undefined;
  if (!slot?.value) return startPlaylist(h, pls.default, shuffle);
  const thing = resolveThing(slot, pls);
  if (thing?.key) return startPlaylist(h, thing.key, shuffle);
  if (thing?.query) return startSearch(h, thing.query, 'music', shuffle);
  // "spiele die Playlist <unbekannt>" → YouTube playlist search; "spiele <x> gemischt" → shuffled search
  return handleRequest(h, slot.value, { playlist: !shuffled, shuffle });
});

/** Nur ein Name (Playlist, letzte Suche, Antwort im Dialog) – kommt vor allem in einer offenen Session. */
const Pick = on(['PickIntent'], (h) => {
  const slot = Alexa.getSlot(h.requestEnvelope, 'playlist');
  if (!slot?.value) return askKind(h);
  const hint = dialogHint(h);
  const thing = resolveThing(slot, getPlaylists());
  if (hint.kind === 'audiobook') return handleRequest(h, thing?.query ?? slot.value, hint);
  if (thing?.key) return startPlaylist(h, thing.key);
  if (thing?.query) return startSearch(h, thing.query);
  return handleRequest(h, slot.value, hint);
});

const SearchPlaylist = on(['SearchPlaylistIntent'], (h) => {
  const query = slotValue(h, 'query');
  return query ? handleRequest(h, query, { playlist: true }) : ask(h, T(h).searchWhat, { awaiting: 'music' }, T(h).searchWhatReprompt);
});

/** Explicit YouTube search: does not jump to an own playlist of the same name. */
const Search = on(['SearchIntent'], (h) => {
  const query = slotValue(h, 'query');
  return query ? handleRequest(h, query, { search: true }) : ask(h, T(h).searchWhat, { awaiting: 'music' }, T(h).searchWhatReprompt);
});

/** „Ja“ after "dauert noch" repeats the search (now usually cached); otherwise start the dialog. */
const Yes = on(['AMAZON.YesIntent'], (h) => {
  if (awaiting(h) === 'launch') {
    const st = getState(userId(h));
    if (st) return resume(h, st, T(h).resumeWith);
  }
  return awaiting(h) === 'retry' ? runAction(h, session(h).retry) : askKind(h);
});
const No = on(['AMAZON.NoIntent'], (h) => (awaiting(h) === 'retry' || awaiting(h) === 'launch' ? askKind(h) : say(h, T(h).bye).getResponse()));

const Pause = on(['AMAZON.PauseIntent', 'PlaybackController.PauseCommandIssued'], (h) =>
  say(h).addAudioPlayerStopDirective().getResponse(),
);

const Stop = on(['AMAZON.StopIntent', 'AMAZON.CancelIntent', 'AMAZON.NavigateHomeIntent'], (h) =>
  h.responseBuilder.speak(T(h).bye).addAudioPlayerStopDirective().getResponse(),
);

const Resume = on(['AMAZON.ResumeIntent', 'PlaybackController.PlayCommandIssued'], (h) => {
  const st = getState(userId(h));
  if (!st) return noState(h);
  return startAt(h, st, st.index, undefined, st.offsetMs);
});

async function step(h, delta) {
  const st = getState(userId(h));
  if (!st) return noState(h);
  const j = neighbor(st, st.index, delta);
  if (j == null) {
    if (delta > 0) {
      return say(h, T(h).lastTrack).addAudioPlayerStopDirective().getResponse();
    }
    return startAt(h, st, st.index); // am Anfang: Titel von vorn
  }
  return startAt(h, st, j);
}

const Next = on(['AMAZON.NextIntent', 'PlaybackController.NextCommandIssued'], (h) => step(h, 1));
const Previous = on(['AMAZON.PreviousIntent', 'PlaybackController.PreviousCommandIssued'], (h) => step(h, -1));

const StartOver = on(['AMAZON.StartOverIntent'], (h) => {
  const st = getState(userId(h));
  return st ? startAt(h, st, st.index) : noState(h);
});

async function setShuffle(h, enabled) {
  const st = getState(userId(h));
  if (!st) return noState(h);
  st.shuffle = enabled;
  try {
    const tracks = await within(h, baseTracks(st), { reserve: 500 });
    const cur = st.order[st.index];
    if (enabled) {
      st.order = [cur, ...shuffled(tracks.filter((t) => t.id !== cur.id))];
      st.index = 0;
    } else {
      st.order = tracks;
      st.index = Math.max(0, tracks.findIndex((t) => t.id === cur.id));
    }
  } catch (e) {
    console.warn('Shuffle: playlist could not be refreshed', e.message);
  }
  saveState(userId(h), st);
  return h.responseBuilder.speak(T(h).shuffle(enabled)).getResponse();
}
const ShuffleOn = on(['AMAZON.ShuffleOnIntent'], (h) => setShuffle(h, true));
const ShuffleOff = on(['AMAZON.ShuffleOffIntent'], (h) => setShuffle(h, false));

function setLoop(h, enabled) {
  const st = getState(userId(h));
  if (!st) return noState(h);
  st.loop = enabled;
  saveState(userId(h), st);
  return h.responseBuilder.speak(T(h).loop(enabled)).getResponse();
}
const LoopOn = on(['AMAZON.LoopOnIntent'], (h) => setLoop(h, true));
const LoopOff = on(['AMAZON.LoopOffIntent'], (h) => setLoop(h, false));

const Help = on(['AMAZON.HelpIntent', 'ListPlaylistsIntent'], (h) => {
  const names = Object.values(getPlaylists().playlists).map((p) => esc(p.name)).join(', ');
  return h.responseBuilder
    .speak(T(h).help(names))
    .reprompt(T(h).askKind())
    .withShouldEndSession(false)
    .getResponse();
});

const Fallback = on(['AMAZON.FallbackIntent'], (h) => {
  switch (awaiting(h)) {
    case 'episode':
      return ask(h, T(h).misheardEpisode, session(h));
    case 'music':
      return ask(h, T(h).misheardMusic, session(h));
    case 'series':
      return ask(h, T(h).misheardSeries, session(h));
    case 'retry':
      return ask(h, T(h).retryReprompt, session(h));
    default:
      return askKind(h, T(h).misheard);
  }
});

const SessionEnded = on(['SessionEndedRequest'], (h) => {
  const r = h.requestEnvelope.request;
  if (r.reason === 'ERROR') console.error('SessionEnded:', JSON.stringify(r.error));
  return h.responseBuilder.getResponse();
});

/* ---------------- AudioPlayer-Events ---------------- */

const PlaybackStarted = on(['AudioPlayer.PlaybackStarted'], (h) => {
  const st = getState(userId(h));
  const idx = st?.order.findIndex((t) => t.id === h.requestEnvelope.request.token) ?? -1;
  if (idx >= 0) {
    st.index = idx;
    st.offsetMs = 0;
    st.fails = 0;
    saveState(userId(h), st);
    prefetchNext(st, idx);
  }
  return h.responseBuilder.getResponse();
});

const PlaybackStopped = on(['AudioPlayer.PlaybackStopped'], (h) => {
  const r = h.requestEnvelope.request;
  const st = getState(userId(h));
  // Only save if it is still the current track (not the one replaced by "next")
  if (st && st.order[st.index]?.id === r.token) {
    st.offsetMs = r.offsetInMilliseconds || 0;
    saveState(userId(h), st);
  }
  return h.responseBuilder.getResponse();
});

const PlaybackFinished = on(['AudioPlayer.PlaybackFinished'], (h) => {
  const st = getState(userId(h));
  if (st && st.order[st.index]?.id === h.requestEnvelope.request.token) {
    st.offsetMs = 0;
    saveState(userId(h), st);
  }
  return h.responseBuilder.getResponse();
});

/** Enqueue the next track on the Alexa side → gapless transition. */
const NearlyFinished = on(['AudioPlayer.PlaybackNearlyFinished'], async (h) => {
  const r = h.requestEnvelope.request;
  const st = getState(userId(h));
  if (!st) return h.responseBuilder.getResponse();
  const cur = st.order.findIndex((t) => t.id === r.token);
  const next = neighbor(st, cur >= 0 ? cur : st.index, 1);
  const j = next == null ? null : await prepare(h, st, next);
  const rb = h.responseBuilder;
  if (j != null) playDirective(rb, st, j, { behavior: 'ENQUEUE', prevToken: r.token });
  return rb.getResponse();
});

const PlaybackFailed = on(['AudioPlayer.PlaybackFailed'], async (h) => {
  const r = h.requestEnvelope.request;
  console.error('PlaybackFailed:', JSON.stringify(r.error), r.token);
  const st = getState(userId(h));
  if (!st) return h.responseBuilder.getResponse();
  st.fails = (st.fails || 0) + 1;
  const cur = st.order.findIndex((t) => t.id === r.token);
  const next = st.fails < 3 ? neighbor(st, cur >= 0 ? cur : st.index, 1) : null;
  if (next == null) {
    saveState(userId(h), st);
    return h.responseBuilder.addAudioPlayerStopDirective().getResponse();
  }
  return startAt(h, st, next);
});

const SystemException = on(['System.ExceptionEncountered'], (h) => {
  console.error('ExceptionEncountered:', JSON.stringify(h.requestEnvelope.request.error));
  return h.responseBuilder.getResponse();
});

const ErrorHandler = {
  canHandle: () => true,
  handle(h, error) {
    console.error('Error:', error?.stack || error);
    // AudioPlayer/remote events must not speak; voice requests keep the conversation open instead of a dead end
    if (!isVoice(h)) return h.responseBuilder.getResponse();
    return h.responseBuilder.speak(T(h).error).reprompt(T(h).askKindReprompt).withShouldEndSession(false).getResponse();
  },
};

/**
 * Dynamic entities: while the session stays open, Alexa also recognises the playlists currently configured
 * (no model rebuild needed) plus the user's recent searches. One-shot phrases still use the uploaded model.
 */
const MAX_ENTITIES = 100;
function withDynamicEntities(h, response) {
  if (!response || response.shouldEndSession !== false) return;
  if (!['LaunchRequest', 'IntentRequest'].includes(reqType(h))) return;
  const values = Object.entries(getPlaylists().playlists).map(([key, p]) => ({
    id: key,
    name: { value: p.name, synonyms: p.synonyms },
  }));
  const taken = new Set(values.map((v) => norm(v.name.value)));
  for (const q of getRecent(userId(h))) {
    if (values.length >= MAX_ENTITIES) break;
    if (!taken.has(norm(q))) values.push({ id: `q:${q}`, name: { value: q } });
  }
  (response.directives ||= []).push({
    type: 'Dialog.UpdateDynamicEntities',
    updateBehavior: 'REPLACE',
    types: [{ name: 'PLAYLIST_NAME', values }],
  });
}

let builder = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    Launch, PlayMusic, PlayAudiobook, Choose, PickNumber, RandomEpisode, MoreEpisodes,
    NewChoice, PlayPlaylist, Pick, SearchPlaylist, Search, Yes, No, Pause, Stop, Resume, Next, Previous, StartOver,
    ShuffleOn, ShuffleOff, LoopOn, LoopOff, Help, Fallback, SessionEnded,
    PlaybackStarted, PlaybackStopped, PlaybackFinished, NearlyFinished, PlaybackFailed, SystemException,
  )
  .addRequestInterceptors({
    process: (h) => {
      h.deadline = Date.now() + BUDGET_MS;
      console.log(`Alexa: ${reqType(h)}${intentName(h) ? ' ' + intentName(h) : ''}`);
    },
  })
  .addResponseInterceptors({ process: withDynamicEntities })
  .addErrorHandlers(ErrorHandler);
if (config.skillId) builder = builder.withSkillId(config.skillId);

export const skill = builder.create();
