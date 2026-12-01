// Keyword parser for free spoken text (AMAZON.SearchQuery and PLAYLIST_NAME slot values).
//
// Alexa's choice between intents with similar sample phrases ("spiele {query}" vs. "spiele hörspiel {series}" vs.
// "spiele {playlist} gemischt") is not deterministic. So the intent only gives a hint, and the meaning comes from
// the words themselves: whatever intent Alexa picks, "hörspiel die drei fragezeichen folge 12" ends up as the same
// request. This part is deterministic and covered by tests.

const LANG = {
  de: {
    lead: [
      'ich möchte gerne', 'ich möchte gern', 'ich möchte', 'ich will', 'ich würde gerne', 'ich würde gern', 'ich hätte gerne',
      'ich hätte gern', 'kannst du', 'spiele mal', 'spiel mal', 'spiele', 'spiel', 'spielt', 'starte', 'start', 'lege', 'leg',
      'mache', 'mach', 'such mal', 'suche nach', 'such nach', 'suche', 'such', 'finde', 'nimm', 'bitte', 'mal', 'mir', 'uns',
      'gerne', 'gern', 'jetzt', 'noch',
    ],
    trail: ['hören', 'abspielen', 'auflegen', 'spielen', 'an', 'ab', 'auf', 'bitte', 'vor', 'jetzt'],
    youtube: ['von youtube', 'auf youtube', 'bei youtube', 'aus youtube', 'über youtube', 'youtube'],
    articles: ['die', 'der', 'das', 'den', 'dem', 'ein', 'eine', 'einen', 'meine', 'meinen', 'mein', 'meiner'],
    audiobook: ['hörspiele', 'hörspiel', 'hörbücher', 'hörbuch'],
    playlist: ['wiedergabeliste', 'playlisten', 'playlists', 'playlist', 'play list'],
    shuffle: ['in zufälliger reihenfolge', 'im zufallsmodus', 'durcheinander', 'gemischt', 'zufällig', 'shuffle'],
    music: ['musik', 'lieder', 'songs', 'song', 'lied', 'titel', 'etwas', 'was', 'sachen'],
    by: ['von', 'vom'],
    episode: ['folge', 'episode'],
    pick: ['lied nummer', 'titel nummer', 'nummer', 'treffer', 'titel', 'track', 'nr'],
  },
  en: {
    lead: [
      'i would like to hear', 'i would like to listen to', 'i want to listen to', 'i want to hear', 'i would like', 'i want',
      'i d like', 'can you', 'please', 'play me', 'play', 'start', 'put on', 'search for', 'search', 'look for', 'find', 'take',
      'some', 'now',
    ],
    trail: ['please', 'now', 'on'],
    youtube: ['from youtube', 'on youtube', 'youtube'],
    articles: ['the', 'a', 'an', 'my'],
    audiobook: ['audio dramas', 'audio drama', 'audiobooks', 'audiobook', 'radio play', 'audio book'],
    playlist: ['playlists', 'playlist', 'play list'],
    shuffle: ['on shuffle', 'shuffled', 'shuffle', 'in random order'],
    music: ['music', 'songs', 'song', 'tracks', 'track', 'something', 'stuff'],
    by: ['by', 'from', 'of'],
    episode: ['episode'],
    pick: ['track number', 'song number', 'number', 'result', 'track', 'no'],
  },
  es: {
    lead: ['me gustaría escuchar', 'quiero escuchar', 'me gustaría', 'quiero', 'reproduce', 'pon', 'busca', 'encuentra', 'elige', 'por favor'],
    trail: ['por favor'],
    youtube: ['de youtube', 'en youtube', 'youtube'],
    articles: ['el', 'la', 'los', 'las', 'un', 'una', 'mi'],
    audiobook: ['radioteatros', 'radioteatro', 'audiolibro'],
    playlist: ['lista de reproducción', 'playlist', 'lista'],
    shuffle: ['en aleatorio', 'aleatoriamente', 'aleatorio', 'mezclado'],
    music: ['música', 'canciones', 'canción', 'temas', 'tema', 'algo'],
    by: ['de', 'del'],
    episode: ['episodio', 'capítulo'],
    pick: ['número', 'resultado', 'pista'],
  },
  fr: {
    lead: ['je voudrais écouter', 'je veux écouter', 'je voudrais', 'je veux', 'joue', 'mets', 'lance', 'cherche', 'recherche', 'trouve', 'prends', "s'il te plaît"],
    trail: ["s'il te plaît"],
    youtube: ['depuis youtube', 'sur youtube', 'youtube'],
    articles: ['le', 'la', 'les', 'l', 'un', 'une', 'ma', 'mon', 'des', 'de'],
    audiobook: ['pièces radiophoniques', 'pièce radiophonique', 'livre audio'],
    playlist: ['playlists', 'playlist', 'liste de lecture'],
    shuffle: ['en aléatoire', 'aléatoirement', 'aléatoire', 'mélangé'],
    music: ['musique', 'chansons', 'chanson', 'titres', 'titre', 'quelque chose'],
    by: ['de', 'du', 'des'],
    episode: ['épisode', 'episode', 'partie'],
    pick: ['numéro', 'résultat', 'piste'],
  },
  it: {
    lead: ['vorrei ascoltare', 'voglio ascoltare', 'vorrei sentire', 'vorrei', 'voglio', 'riproduci', 'metti', 'avvia', 'cerca', 'trova', 'prendi', 'per favore'],
    trail: ['per favore'],
    youtube: ['da youtube', 'su youtube', 'youtube'],
    articles: ['il', 'lo', 'la', 'i', 'gli', 'le', 'l', 'un', 'uno', 'una', 'mia', 'mio'],
    audiobook: ['radiodrammi', 'radiodramma', 'audiolibro'],
    playlist: ['playlist', 'scaletta'],
    shuffle: ['in modo casuale', 'casualmente', 'casuale', 'in shuffle', 'mescolato'],
    music: ['musica', 'canzoni', 'canzone', 'brani', 'brano', 'qualcosa'],
    by: ['di', 'dei', 'del', 'degli'],
    episode: ['episodio', 'puntata', 'parte'],
    pick: ['numero', 'risultato', 'traccia'],
  },
};

const lists = Object.fromEntries(
  Object.entries(LANG).map(([k, v]) => [
    k,
    // longest phrase first, split into words
    Object.fromEntries(Object.entries(v).map(([n, l]) => [n, l.map((p) => p.split(' ')).sort((a, b) => b.length - a.length)])),
  ]),
);

const langOf = (locale) => (lists[String(locale || '').slice(0, 2).toLowerCase()] ? String(locale).slice(0, 2).toLowerCase() : 'de');

/* ---------- numbers ---------- */

const DE_U = { ein: 1, eins: 1, eine: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9 };
const DE_TEEN = { zehn: 10, elf: 11, zwölf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19 };
const DE_TENS = { zwanzig: 20, dreißig: 30, dreissig: 30, vierzig: 40, fünfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90 };
const DE_UNIT = '(ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun)';
const DE_TEN = '(zwanzig|dreißig|dreissig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig)';

/** German number word up to 999 ("hundertfünfundzwanzig") → number, else null */
function deNumber(w) {
  let n = 0;
  let rest = w;
  const h = new RegExp(`^${DE_UNIT}?hundert(und)?`).exec(rest);
  if (h) {
    n = 100 * (h[1] ? DE_U[h[1]] : 1);
    rest = rest.slice(h[0].length);
    if (!rest) return n;
  }
  if (rest in DE_TEEN) return n + DE_TEEN[rest];
  if (rest in DE_U) return n + DE_U[rest];
  const t = new RegExp(`^(?:${DE_UNIT}und)?${DE_TEN}$`).exec(rest);
  return t ? n + DE_TENS[t[2]] + (t[1] ? DE_U[t[1]] : 0) : null;
}

const EN = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const EN_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** Number at toks[i] (digits, German or English words) → { value, len } or null */
function numberAt(toks, i, lang) {
  const w = toks[i]?.n;
  if (!w) return null;
  if (/^\d{1,4}$/.test(w)) return { value: Number(w), len: 1 };
  if (lang === 'de') {
    const v = deNumber(w);
    return v == null ? null : { value: v, len: 1 };
  }
  if (lang === 'en') {
    if (w in EN) return { value: EN[w], len: 1 };
    if (w in EN_TENS) {
      const u = toks[i + 1]?.n;
      return u in EN && EN[u] < 10 ? { value: EN_TENS[w] + EN[u], len: 2 } : { value: EN_TENS[w], len: 1 };
    }
  }
  return null;
}

/* ---------- token helpers (keep the original spelling for search and speech) ---------- */

function tokenize(text) {
  return String(text || '')
    .replace(/[’']/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((o) => ({ o, n: o.toLowerCase().replace(/[^\p{L}\p{N}#]+/gu, '') }));
}

const matchAt = (toks, i, phrase) => phrase.every((w, k) => toks[i + k]?.n === w);
const firstAt = (toks, i, phrases) => phrases.find((p) => matchAt(toks, i, p));

/** Removes a phrase at the start; returns its length or 0. Also takes an article in front ("die playlist"). */
function stripStart(toks, phrases, { articles } = {}) {
  let i = 0;
  if (articles) i = firstAt(toks, 0, articles)?.length || 0;
  const p = firstAt(toks, i, phrases);
  if (!p) return 0;
  toks.splice(0, i + p.length);
  return i + p.length;
}

function stripEnd(toks, phrases) {
  const p = phrases.find((ph) => ph.length <= toks.length && matchAt(toks, toks.length - ph.length, ph));
  if (!p) return 0;
  toks.splice(toks.length - p.length, p.length);
  return p.length;
}

/** Removes every occurrence of the phrases anywhere; returns true if one was found. */
function stripAll(toks, phrases) {
  let found = false;
  for (let i = 0; i < toks.length; ) {
    const p = firstAt(toks, i, phrases);
    if (p) {
      toks.splice(i, p.length);
      found = true;
    } else i++;
  }
  return found;
}

/**
 * Spoken text → { q, kind, playlist, shuffle, episode, pick }
 *   q:        what remains to search for (original spelling)
 *   kind:     'music' | 'audiobook' | null (only if a keyword said so)
 *   playlist: the user asked for a playlist
 *   shuffle:  "gemischt", "zufällig", …
 *   episode:  "folge 12" → 12
 *   pick:     "nummer 3" (without anything else) → 3, picks a search result / track
 */
export function parseRequest(text, locale) {
  const lang = langOf(locale);
  const L = lists[lang];
  const toks = tokenize(text);
  const r = { q: '', kind: null, playlist: false, shuffle: false, episode: null, pick: null };

  stripAll(toks, L.youtube);
  if (stripAll(toks, L.shuffle)) r.shuffle = true;

  // "folge 12" anywhere (also "folge zwölf")
  for (let i = 0; i < toks.length; i++) {
    const p = firstAt(toks, i, L.episode);
    const num = p && numberAt(toks, i + p.length, lang);
    if (num) {
      r.episode = num.value;
      toks.splice(i, p.length + num.len);
      break;
    }
  }

  // fillers and verbs at the edges, repeated ("ich möchte bitte mal …")
  for (let changed = true; changed && toks.length; ) {
    changed = false;
    if (stripStart(toks, L.lead)) changed = true;
    if (toks.length > 1 && stripEnd(toks, L.trail)) changed = true;
  }

  // keywords at the start ("hörspiel …", "die playlist …", "lieder von …") or at the end ("… hörspiel")
  for (let changed = true; changed && toks.length; ) {
    changed = false;
    if (stripStart(toks, L.audiobook, { articles: L.articles }) || stripEnd(toks, L.audiobook)) {
      r.kind = 'audiobook';
      changed = true;
    }
    if (stripStart(toks, L.playlist, { articles: L.articles }) || stripEnd(toks, L.playlist)) {
      r.playlist = true;
      changed = true;
    }
    // music words only count alone or before "von" ("musik", "lieder von queen"), never inside a title
    const m = firstAt(toks, 0, L.music);
    if (m && (toks.length === m.length || firstAt(toks, m.length, L.by))) {
      toks.splice(0, m.length);
      r.kind ??= 'music';
      changed = true;
    }
    if (r.kind && stripStart(toks, L.by)) changed = true;
    if (stripStart(toks, L.lead)) changed = true;
  }

  // "nummer 3" on its own picks a result
  if (r.episode == null) {
    const p = firstAt(toks, 0, L.pick);
    const num = p && numberAt(toks, p.length, lang);
    if (num && toks.length === p.length + num.len) {
      r.pick = num.value;
      toks.length = 0;
    }
  }

  r.q = toks.map((t) => t.o).join(' ').replace(/^[\s,.;:!?-]+|[\s,.;:!-]+$/g, '').trim();
  // "die drei fragezeichen folge 12" is an audio drama even without the word
  if (r.episode != null && r.q) r.kind ??= 'audiobook';
  return r;
}
