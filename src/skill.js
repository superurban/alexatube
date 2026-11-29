import Alexa from 'ask-sdk-core';
import { config, getPlaylists } from './config.js';
import { strings } from './i18n.js';
import { addRecent, getRecent, getState, getStateOfKind, saveState, takePending } from './state.js';
import { audioUrl, ensureAudio, getTracks, loadPlaylistByUrl, searchEpisodes, searchPlaylists, searchTracks } from './youtube.js';

/** So lange warten wir maximal auf einen Download, bevor wir Alexa die URL geben (Skill-Timeout: 8 s). */
const PREP_MS = 5000;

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
const T = (h) => strings(h.requestEnvelope.request?.locale);
const userId = (h) => h.requestEnvelope.context.System.user.userId;
const reqType = (h) => Alexa.getRequestType(h.requestEnvelope);
const intentName = (h) => (reqType(h) === 'IntentRequest' ? Alexa.getIntentName(h.requestEnvelope) : null);

/** Handler for request types and/or intent names. */
const on = (names, handle) => ({
  canHandle: (h) => names.includes(reqType(h)) || names.includes(intentName(h)),
  handle,
});

/** Speech output only for voice commands – buttons/remote (PlaybackController) must not speak. */
function say(h, text) {
  const rb = h.responseBuilder;
  if (text && !/^(PlaybackController|AudioPlayer)\./.test(reqType(h))) rb.speak(text);
  return rb;
}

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

/** Index des Nachbartitels (mit Loop-Umbruch) oder null. */
function neighbor(st, i, delta) {
  const n = st.order.length;
  const j = i + delta;
  if (j >= 0 && j < n) return j;
  return st.loop ? (j + n) % n : null;
}

/** Briefly waits for the download; skips tracks that cannot be loaded. Returns the playable index or null. */
async function prepare(st, from) {
  let i = from;
  for (let tries = 0; tries < 3 && i != null; tries++) {
    const r = await Promise.race([
      ensureAudio(st.order[i].id).then(() => 'ok', () => 'fail'),
      sleep(PREP_MS).then(() => 'slow'),
    ]);
    if (r !== 'fail') return i;
    i = neighbor(st, i, 1);
  }
  return null;
}

function prefetchNext(st, i) {
  const n = neighbor(st, i, 1);
  if (n != null) ensureAudio(st.order[n].id).catch(() => {});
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
  const j = await prepare(st, i);
  if (j == null) {
    return h.responseBuilder
      .speak(T(h).trackFailed)
      .addAudioPlayerStopDirective()
      .getResponse();
  }
  st.index = j;
  st.offsetMs = j === i ? offset : 0;
  saveState(userId(h), st);
  prefetchNext(st, j);
  const rb = say(h, speech);
  playDirective(rb, st, j, { offset: st.offsetMs });
  return rb.getResponse();
}

async function startPlaylist(h, key, shuffle) {
  const pl = getPlaylists().playlists[key];
  let tracks;
  try {
    tracks = await getTracks(key);
  } catch (e) {
    console.error('Playlist laden:', e.message);
    return h.responseBuilder.speak(T(h).playlistFailed(esc(pl.name))).getResponse();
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
function startQueue(h, { kind = 'music', name, base, order, shuffle, speech }) {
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
  };
  h.attributesManager.setSessionAttributes({});
  return startAt(h, st, 0, speech);
}

async function startSearch(h, query, kind = 'music') {
  let tracks;
  try {
    tracks = await searchTracks(query, kind);
  } catch (e) {
    console.error('Suche:', e.message.split('\n')[0]);
    // Music: keep the conversation open instead of a dead end
    if (kind === 'music') return ask(h, T(h).nothingFoundAsk(esc(query)), { awaiting: 'music' }, T(h).askMusicReprompt);
    return h.responseBuilder.speak(T(h).nothingFound(esc(query))).getResponse();
  }
  if (kind === 'music') addRecent(userId(h), query);
  // Naming the first hit lets the user notice a misheard request ("Alexa, next" skips it)
  return startQueue(h, { kind, name: T(h).searchName(query), base: tracks, speech: T(h).playingResults(esc(query), esc(tracks[0].title)) });
}

/** Spoken text: a known playlist (name/synonym, tolerant) or else a YouTube search. */
function startFromQuery(h, query) {
  const key = matchPlaylist(query, getPlaylists());
  return key ? startPlaylist(h, key) : startSearch(h, query);
}

/** Searches YouTube playlists and plays the best hit; falls back to a plain track search. */
async function startPlaylistSearch(h, query) {
  const q = String(query).replace(/\s+/g, ' ').trim();
  try {
    const hit = (await searchPlaylists(q)).find((p) => p.count == null || p.count >= 3);
    if (hit) {
      const { title, tracks } = await loadPlaylistByUrl(hit.url);
      const name = title || hit.title;
      addRecent(userId(h), q);
      return startQueue(h, { name, base: tracks, speech: T(h).playingFoundPlaylist(esc(name)) });
    }
  } catch (e) {
    console.warn('Playlist-Suche:', e.message.split('\n')[0]);
  }
  return startSearch(h, q);
}

/** Wunsch aus dem Admin („Auf Echo abspielen“). */
async function playPending(h, p) {
  if (p.key && getPlaylists().playlists[p.key]) return startPlaylist(h, p.key);
  if (p.url) {
    try {
      const { title, tracks } = await loadPlaylistByUrl(p.url);
      const name = title || p.title || 'Playlist';
      return startQueue(h, { name, base: tracks, speech: T(h).playing(esc(name), false) });
    } catch (e) {
      console.error('Wunsch laden:', e.message.split('\n')[0]);
      return h.responseBuilder.speak(T(h).playlistFailed(esc(p.title || 'Playlist'))).getResponse();
    }
  }
  if (p.query) return startFromQuery(h, p.query);
  return askKind(h, T(h).welcome);
}

/* ---------- Dialog: Musik / Hörspiel erfragen ---------- */

const session = (h) => h.attributesManager.getSessionAttributes();
const awaiting = (h) => session(h).awaiting;

/** Stellt eine Frage und merkt sich im Session-Attribut, worauf die nächste Antwort gehört. */
function ask(h, speech, attrs, reprompt = speech) {
  h.attributesManager.setSessionAttributes(attrs);
  return h.responseBuilder.speak(speech).reprompt(reprompt).withShouldEndSession(false).getResponse();
}

const askKind = (h, prefix = '') =>
  ask(h, T(h).askKind(prefix), { awaiting: 'kind' }, T(h).askKindReprompt);

const askMusic = (h) =>
  ask(h, T(h).askMusic, { awaiting: 'music' }, T(h).askMusicReprompt);

const askSeries = (h) =>
  ask(h, T(h).askSeries, { awaiting: 'series' }, T(h).askSeriesReprompt);

const SUGGESTIONS = 5;

/** Fragt nach der Folge und schlägt SUGGESTIONS zufällige vor. */
async function askEpisode(h, series, prefix = '') {
  let episodes;
  try {
    episodes = await searchEpisodes(series, T(h).episodeWord);
  } catch (e) {
    console.error('Folgen suchen:', e.message.split('\n')[0]);
    return ask(h, T(h).seriesNotFound(series), { awaiting: 'series' });
  }
  if (!episodes.length) {
    // keine nummerierten Folgen gefunden → ganz normale Suche
    return startSearch(h, series, 'audiobook');
  }
  const picks = shuffled(episodes).slice(0, SUGGESTIONS).sort((a, b) => a.num - b.num);
  const list = picks.map((e) => T(h).episodeLabel(e.num)).join(', ');
  return ask(
    h,
    T(h).askEpisode(prefix, series, list),
    { awaiting: 'episode', series },
    T(h).askEpisodeReprompt,
  );
}

function playEpisode(h, series, episodes, idx) {
  const e = episodes[idx];
  return startQueue(h, {
    kind: 'audiobook',
    name: T(h).episodeName(series, e.num),
    base: episodes,
    order: episodes.slice(idx),
    shuffle: false, // Hörspielfolgen laufen der Reihe nach
    speech: T(h).playingEpisode(series, e.num),
  });
}

const noState = (h) =>
  h.responseBuilder.speak(T(h).nothingPlaying).getResponse();

/* ---------------- Handler ---------------- */

/** Macht mit dem gemerkten Stand weiter (Titel + Position). */
function resume(h, st, prefix) {
  h.attributesManager.setSessionAttributes({});
  return startAt(h, st, st.index, `${prefix} ${st.name}.`, st.offsetMs);
}

const Launch = on(['LaunchRequest'], (h) => {
  const pending = takePending();
  if (pending) return playPending(h, pending);
  const st = getState(userId(h));
  return st ? resume(h, st, T(h).resumeWith) : askKind(h, T(h).welcome);
});

/** „Musik“ → letzte Musik weiterspielen; „Musik Parcels“ → direkt Parcels. */
const PlayMusic = on(['PlayMusicIntent'], (h) => {
  const query = Alexa.getSlotValue(h.requestEnvelope, 'query');
  if (query) return startFromQuery(h, query);
  const st = getStateOfKind(userId(h), 'music');
  return st ? resume(h, st, T(h).resumeShort) : askMusic(h);
});

/** „Hörspiel“ → letztes Hörspiel weiter; „Hörspiel <Serie>“ → Folge erfragen. */
const PlayAudiobook = on(['PlayAudiobookIntent'], (h) => {
  const series = Alexa.getSlotValue(h.requestEnvelope, 'series');
  if (series) return askEpisode(h, series);
  const st = getStateOfKind(userId(h), 'audiobook');
  return st ? resume(h, st, T(h).resumeShort) : askSeries(h);
});

const NewChoice = on(['NewChoiceIntent'], (h) => askKind(h));

/** Freie Antwort auf „Was möchtest du hören?“ bzw. „Welches Hörspiel?“. */
const Choose = on(['ChooseIntent'], (h) => {
  const query = Alexa.getSlotValue(h.requestEnvelope, 'query');
  if (!query) return askKind(h);
  return awaiting(h) === 'series' ? askEpisode(h, query) : startFromQuery(h, query);
});

const inEpisodeDialog = (h) => awaiting(h) === 'episode';

const PickEpisode = {
  canHandle: (h) => intentName(h) === 'EpisodeIntent',
  async handle(h) {
    if (!inEpisodeDialog(h)) return askKind(h);
    const { series } = session(h);
    const num = Number(Alexa.getSlotValue(h.requestEnvelope, 'number'));
    let episodes;
    try {
      episodes = await searchEpisodes(series, T(h).episodeWord);
    } catch {
      return askSeries(h);
    }
    const idx = episodes.findIndex((e) => e.num === num);
    if (idx < 0) return askEpisode(h, series, T(h).episodeNotFound(num));
    return playEpisode(h, series, episodes, idx);
  },
};

const RandomEpisode = {
  canHandle: (h) => inEpisodeDialog(h) && ['RandomEpisodeIntent', 'AMAZON.ShuffleOnIntent'].includes(intentName(h)),
  async handle(h) {
    const { series } = session(h);
    let episodes;
    try {
      episodes = await searchEpisodes(series, T(h).episodeWord);
    } catch {
      return askSeries(h);
    }
    if (!episodes.length) return askSeries(h);
    return playEpisode(h, series, episodes, Math.floor(Math.random() * episodes.length));
  },
};

const MoreEpisodes = {
  canHandle: (h) => inEpisodeDialog(h) && intentName(h) === 'MoreEpisodesIntent',
  handle: (h) => askEpisode(h, session(h).series),
};

const PlayPlaylist = on(['PlayPlaylistIntent', 'PlayShuffledIntent'], async (h) => {
  const pls = getPlaylists();
  const slot = Alexa.getSlot(h.requestEnvelope, 'playlist');
  const shuffle = Alexa.getIntentName(h.requestEnvelope) === 'PlayShuffledIntent' ? true : undefined;
  if (!slot?.value) return startPlaylist(h, pls.default, shuffle);
  const thing = resolveThing(slot, pls);
  if (thing?.key) return startPlaylist(h, thing.key, shuffle);
  if (thing?.query) return startSearch(h, thing.query);
  // "Playlist <unbekannt>" → auf YouTube nach einer solchen Playlist suchen
  return startPlaylistSearch(h, slot.value);
});

/** Nur ein Name (Playlist, Favorit, letzte Suche) – kommt vor allem als Antwort in einer offenen Session. */
const Pick = on(['PickIntent'], (h) => {
  const slot = Alexa.getSlot(h.requestEnvelope, 'playlist');
  if (!slot?.value) return askKind(h);
  const thing = resolveThing(slot, getPlaylists());
  if (awaiting(h) === 'series') return askEpisode(h, thing?.query ?? slot.value);
  if (thing?.key) return startPlaylist(h, thing.key);
  return startSearch(h, thing?.query ?? slot.value);
});

const SearchPlaylist = on(['SearchPlaylistIntent'], (h) => {
  const query = Alexa.getSlotValue(h.requestEnvelope, 'query');
  return query ? startPlaylistSearch(h, query) : ask(h, T(h).searchWhat, { awaiting: 'music' }, T(h).searchWhatReprompt);
});

const Search = on(['SearchIntent'], (h) => {
  const query = Alexa.getSlotValue(h.requestEnvelope, 'query');
  if (!query) {
    return h.responseBuilder
      .speak(T(h).searchWhat)
      .reprompt(T(h).searchWhatReprompt)
      .withShouldEndSession(false)
      .getResponse();
  }
  return startSearch(h, query);
});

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
    const tracks = await baseTracks(st);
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
  const names = Object.values(getPlaylists().playlists).map((p) => p.name).join(', ');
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
  const j = next == null ? null : await prepare(st, next);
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
    return h.responseBuilder.speak(T(h).error).getResponse();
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
    Launch, PlayMusic, PlayAudiobook, Choose, PickEpisode, RandomEpisode, MoreEpisodes,
    NewChoice, PlayPlaylist, Pick, SearchPlaylist, Search, Pause, Stop, Resume, Next, Previous, StartOver,
    ShuffleOn, ShuffleOff, LoopOn, LoopOff, Help, Fallback, SessionEnded,
    PlaybackStarted, PlaybackStopped, PlaybackFinished, NearlyFinished, PlaybackFailed, SystemException,
  )
  .addRequestInterceptors({
    process: (h) => console.log(`Alexa: ${reqType(h)}${intentName(h) ? ' ' + intentName(h) : ''}`),
  })
  .addResponseInterceptors({ process: withDynamicEntities })
  .addErrorHandlers(ErrorHandler);
if (config.skillId) builder = builder.withSkillId(config.skillId);

export const skill = builder.create();
