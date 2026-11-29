/* AlexaTube – Playlist-Verwaltung. Kein Build-Schritt, kein Framework. */

const T = {
  de: {
    title: 'Was soll Alexa spielen?',
    lede: 'Such eine YouTube-Playlist oder füg einen Link ein, gib ihr einen Namen, den du aussprechen kannst – fertig.',
    ph: 'Playlist suchen oder YouTube-Link einfügen …',
    paste: 'Einfügen',
    hint: 'Suchbegriff eingeben oder den Link einer Playlist einfügen.',
    searching: 'Suche läuft …',
    hits: (n, q) => `${n} Playlists für „${q}“`,
    filter: 'Treffer filtern',
    all: 'Alle',
    minTracks: (n) => `ab ${n} Titeln`,
    none: 'Nichts gefunden',
    noneSub: 'Anderer Suchbegriff oder weniger Filter?',
    adopt: 'Übernehmen',
    have: 'Schon dabei',
    tracks: (n) => `${n} Titel`,
    dur: (s) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} Std. ${m} Min.` : `${Math.max(m, 1)} Min.`; },
    mine: 'Deine Playlists',
    mineFilter: 'Meine Playlists filtern',
    emptyMine: 'Noch nichts da',
    emptyMineSub: 'Suche oben nach einer Playlist und übernimm sie.',
    noMatch: 'Keine Playlist passt zum Filter',
    def: 'Standard',
    makeDef: 'Als Standard festlegen',
    edit: 'Bearbeiten',
    del: 'Entfernen',
    noSyn: 'keine Synonyme',
    invocation: 'Aufrufname',
    saving: 'Speichert …',
    saved: 'Gespeichert',
    removed: (n) => `„${n}“ entfernt`,
    undo: 'Rückgängig',
    added: (n) => `„${n}“ hinzugefügt`,
    modelNote: 'Das Sprachmodell wurde automatisch neu erzeugt. Damit Alexa die Änderung versteht, in der Alexa Developer Console unter Build → JSON Editor einfügen und „Build Model“ drücken:',
    modelNoteFail: 'Das Sprachmodell konnte nicht automatisch geschrieben werden. Du kannst es hier trotzdem kopieren:',
    queue: 'Auf Echo',
    queued: (inv) => `Vorgemerkt – sag jetzt: „Alexa, öffne ${inv}“`,
    synced: 'Sprachmodell wurde an Amazon übertragen (Build läuft ein paar Minuten)',
    syncFail: (m) => `Upload zu Amazon fehlgeschlagen: ${m}`,
    modelCopy: (l) => `${l} kopieren`,
    copied: 'In die Zwischenablage kopiert',
    modelDone: 'Erledigt',
    editTitle: 'Playlist',
    name: 'Gesprochener Name',
    syn: 'Synonyme',
    synHint: 'Mit Enter bestätigen',
    synPh: 'z. B. workout',
    link: 'YouTube-Link',
    linkBad: 'Das ist kein YouTube-Playlist-Link.',
    linkDup: 'Diese Playlist ist schon eingetragen.',
    loading: 'Lade Titel und Vorschaubild …',
    loaded: (t) => `Übernommen: ${t}`,
    loadFail: 'Link konnte nicht geprüft werden – du kannst trotzdem speichern.',
    makeDefToggle: 'Wird bei „Alexa, öffne …“ gespielt',
    cancel: 'Abbrechen',
    save: 'Speichern',
    login: 'Anmelden',
    loginTitle: 'Playlists verwalten',
    loginLede: 'Dieser Bereich ist geschützt.',
    pw: 'Passwort',
    wrong: 'Passwort stimmt nicht.',
    cookie: 'Login ok, aber der Browser speichert das Cookie nicht (HTTP statt HTTPS?).',
    locked: 'Zu viele Versuche. Bitte in 15 Minuten erneut probieren.',
    logout: 'Abmelden',
    failed: 'Das hat nicht geklappt',
    searchFail: 'Die Suche ist fehlgeschlagen',
    close: 'Schließen',
  },
  en: {
    title: 'What should Alexa play?',
    lede: 'Search a YouTube playlist or paste a link, give it a name you can say out loud – done.',
    ph: 'Search playlists or paste a YouTube link …',
    paste: 'Paste',
    hint: 'Type a search term or paste a playlist link.',
    searching: 'Searching …',
    hits: (n, q) => `${n} playlists for “${q}”`,
    filter: 'Filter results',
    all: 'All',
    minTracks: (n) => `${n}+ tracks`,
    none: 'Nothing found',
    noneSub: 'Try another term or fewer filters.',
    adopt: 'Add',
    have: 'Already added',
    tracks: (n) => `${n} tracks`,
    dur: (s) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${m} min` : `${Math.max(m, 1)} min`; },
    mine: 'Your playlists',
    mineFilter: 'Filter my playlists',
    emptyMine: 'Nothing here yet',
    emptyMineSub: 'Search for a playlist above and add it.',
    noMatch: 'No playlist matches the filter',
    def: 'Default',
    makeDef: 'Make default',
    edit: 'Edit',
    del: 'Remove',
    noSyn: 'no synonyms',
    invocation: 'Invocation name',
    saving: 'Saving …',
    saved: 'Saved',
    removed: (n) => `“${n}” removed`,
    undo: 'Undo',
    added: (n) => `“${n}” added`,
    modelNote: 'The voice model was rebuilt automatically. For Alexa to pick up the change, paste it in the Alexa Developer Console under Build → JSON Editor and press “Build Model”:',
    modelNoteFail: 'The voice model could not be written automatically. You can still copy it here:',
    queue: 'To Echo',
    queued: (inv) => `Queued – now say: “Alexa, open ${inv}”`,
    synced: 'Voice model sent to Amazon (the build takes a few minutes)',
    syncFail: (m) => `Upload to Amazon failed: ${m}`,
    modelCopy: (l) => `Copy ${l}`,
    copied: 'Copied to clipboard',
    modelDone: 'Done',
    editTitle: 'Playlist',
    name: 'Spoken name',
    syn: 'Synonyms',
    synHint: 'Confirm with Enter',
    synPh: 'e.g. workout',
    link: 'YouTube link',
    linkBad: 'That is not a YouTube playlist link.',
    linkDup: 'This playlist is already in your list.',
    loading: 'Loading title and thumbnail …',
    loaded: (t) => `Picked up: ${t}`,
    loadFail: 'Could not check the link – you can still save.',
    makeDefToggle: 'Plays on “Alexa, open …”',
    cancel: 'Cancel',
    save: 'Save',
    login: 'Sign in',
    loginTitle: 'Manage playlists',
    loginLede: 'This area is protected.',
    pw: 'Password',
    wrong: 'Wrong password.',
    cookie: 'Login ok, but the browser does not keep the cookie (HTTP instead of HTTPS?).',
    locked: 'Too many attempts. Try again in 15 minutes.',
    logout: 'Sign out',
    failed: 'That did not work',
    searchFail: 'Search failed',
    close: 'Close',
  },
};

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

let lang = store.get('at-lang') || ((navigator.language || '').toLowerCase().startsWith('de') ? 'de' : 'en');
const t = (k, ...a) => (typeof T[lang][k] === 'function' ? T[lang][k](...a) : T[lang][k]);

/* ---------- DOM-Helfer ---------- */

const SVG = 'http://www.w3.org/2000/svg';
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}
const icon = (name) => {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('class', 'i');
  s.innerHTML = `<use href="#i-${name}"/>`;
  return s;
};
const $app = document.getElementById('app');

async function api(path, opts = {}) {
  const res = await fetch(`api/${path}`, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== 'login') { renderLogin(); throw new Error('unauthorized'); }
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
  return data;
}

function toast(msg, { action, onAction, bad, ms = 5000 } = {}) {
  const el = h('div', { class: `toast${bad ? ' bad' : ''}` }, h('span', {}, msg));
  if (action) el.append(h('button', { onclick: () => { onAction(); el.remove(); } }, action));
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

/* ---------- Kleinkram ---------- */

const slug = (s) => {
  const base = String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
  return base || 'playlist';
};
const WARM = ['#ffd9cc', '#ffe8b5', '#d3f1e2', '#ffd0dc', '#e4dcff', '#d2e9ff'];
const tint = (s) => WARM[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % WARM.length];
const listId = (u) => { try { return new URL(u).searchParams.get('list') || ''; } catch { return ''; } };
const isYT = (s) => { try { return /(^|\.)youtube\.com$/.test(new URL(s.trim()).hostname) && !!new URL(s.trim()).searchParams.get('list'); } catch { return false; } };
const looksURL = (s) => /^(https?:\/\/|www\.|(m\.|music\.)?youtube\.com|youtu\.be)/i.test(s.trim());

/** "42 Titel · 3 Std. 12 Min." – fehlende Angaben werden weggelassen */
const stats = (x) => [x.count != null && t('tracks', x.count), x.seconds && t('dur', x.seconds)].filter(Boolean).join(' · ');

function thumb(src, label, count) {
  const box = h('div', { class: 'thumb', style: `background:${tint(label)}` });
  const ph = h('div', { class: 'ph' }, (String(label).trim()[0] || '♪').toUpperCase());
  box.append(ph);
  if (src) {
    const img = h('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('load', () => ph.remove());
    img.addEventListener('error', () => img.remove());
    box.append(img);
  }
  if (count != null) box.append(h('div', { class: 'badge' }, icon('list'), String(count)));
  return box;
}

/* ---------- Zustand ---------- */

const state = {
  doc: null, // { invocationName, default, playlists: [{key,name,synonyms,url,thumbnail}] }
  results: null, // { q, items } | { q, loading } | { q, error }
  minTracks: 0,
  resultFilter: '',
  listFilter: '',
  saveState: 'saved',
  modelDirty: store.get('at-model-dirty') === '1',
};

const modelSig = (d) => JSON.stringify([d.invocationName, d.playlists.map((p) => [p.name, p.synonyms])]);
let saveChain = Promise.resolve();

function persist(next, { silent } = {}) {
  const prevSig = state.doc ? modelSig(state.doc) : null;
  state.doc = next;
  setSaveState('busy');
  saveChain = saveChain.then(async () => {
    try {
      const saved = await api('playlists', { method: 'PUT', body: next });
      state.doc = saved;
      state.built = saved.built !== false;
      const modelChanged = prevSig && modelSig(saved) !== prevSig;
      if (saved.synced === true) { state.modelDirty = false; store.set('at-model-dirty', '0'); if (modelChanged) toast(t('synced')); }
      else {
        if (saved.synced === false) toast(t('syncFail', saved.syncError || ''), { bad: true, ms: 9000 });
        if (modelChanged) { state.modelDirty = true; store.set('at-model-dirty', '1'); }
      }
      setSaveState('saved');
    } catch (e) {
      if (e.message === 'unauthorized') return;
      setSaveState('err');
      toast(`${t('failed')}: ${e.message}`, { bad: true, ms: 7000 });
      try { state.doc = await api('playlists'); } catch {}
    }
    if (!silent) renderMine();
    renderNotice();
    paintResults();
  });
  return saveChain;
}

function setSaveState(s) {
  state.saveState = s;
  const el = document.getElementById('saved');
  if (!el) return;
  el.className = `saved${s === 'busy' ? ' busy' : s === 'err' ? ' err' : ''}`;
  el.querySelector('span').textContent = s === 'busy' ? t('saving') : s === 'err' ? t('failed') : t('saved');
}

const hasUrl = (u, exceptKey) => state.doc.playlists.some((p) => p.key !== exceptKey && listId(p.url) === listId(u));
const uniqueKey = (name) => {
  const taken = new Set(state.doc.playlists.map((p) => p.key));
  let key = slug(name), i = 2;
  if (/^\d+$/.test(key)) key = `pl-${key}`;
  const base = key;
  while (taken.has(key)) key = `${base}-${i++}`;
  return key;
};

/* ---------- Login ---------- */

function renderLogin(msg) {
  const input = h('input', { type: 'password', placeholder: t('pw'), autocomplete: 'current-password', autofocus: true, 'aria-label': t('pw') });
  const hint = h('p', { class: `hint${msg ? ' bad' : ''}` }, msg || t('loginLede'));
  const form = h('form', { class: 'paste', onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api('login', { method: 'POST', body: { password: input.value } });
      if (!(await api('session')).ok) return renderLogin(t('cookie'));
      start();
    } catch (err) {
      renderLogin(err.status === 429 ? t('locked') : err.status === 401 ? t('wrong') : `${t('failed')}: ${err.message} (${err.status || 'network'})`);
    }
  } }, icon('link'), input, h('button', { class: 'go', type: 'submit', 'aria-label': t('login') }, icon('arrow')));
  $app.replaceChildren(h('div', { class: 'shell' }, topbar(false), h('div', { class: 'login tile' }, h('h1', {}, t('loginTitle')), form, hint)));
  input.focus();
}

function topbar(authed) {
  return h('div', { class: 'top' },
    h('div', { class: 'brand' }, h('span', { class: 'dot' }, (() => { const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = '<path d="M5 2.5v19l16-9.5z"/>'; return s; })()), h('span', {}, 'alexatube', h('em', {}, '.admin'))),
    authed && h('div', { id: 'saved', class: 'saved' }, h('i'), h('span', {}, t('saved'))),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Language' },
      ['de', 'en'].map((l) => h('button', { class: lang === l ? 'on' : '', onclick: () => { lang = l; store.set('at-lang', l); document.documentElement.lang = l; boot(); } }, l.toUpperCase()))),
    authed && h('button', { class: 'btn sm glass', onclick: async () => { await api('logout', { method: 'POST' }).catch(() => {}); renderLogin(); } }, t('logout')),
  );
}

/* ---------- Hauptansicht ---------- */

let searchInput;

function renderApp() {
  searchInput = h('input', { type: 'text', placeholder: t('ph'), 'aria-label': t('ph'), autocomplete: 'off', enterkeyhint: 'search', autofocus: true });
  const pasteBtn = navigator.clipboard?.readText
    ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        try { searchInput.value = (await navigator.clipboard.readText()).trim(); searchInput.focus(); if (looksURL(searchInput.value)) form.requestSubmit(); } catch {}
      } }, t('paste'))
    : null;
  const goBtn = h('button', { class: 'go', id: 'go', type: 'submit', 'aria-label': 'Go' }, icon('arrow'));
  const form = h('form', { class: 'paste', onsubmit: (e) => { e.preventDefault(); submit(searchInput.value); } }, icon('search'), searchInput, pasteBtn, goBtn);

  $app.replaceChildren(h('div', { class: 'shell' },
    topbar(true),
    h('main', { class: 'tile' },
      h('h1', {}, t('title')),
      h('p', { class: 'lede' }, t('lede')),
      form,
      h('p', { class: 'hint' }, t('hint')),
      h('section', { id: 'results', class: 'results', hidden: true }),
      h('hr', { class: 'sep' }),
      h('section', { id: 'mine' }),
      h('div', { id: 'notice' }),
    ),
  ));
  renderMine();
  renderNotice();
  paintResults();
  setSaveState(state.saveState);
}

function setBusy(on) {
  const go = document.getElementById('go');
  if (!go) return;
  go.disabled = on;
  go.replaceChildren(on ? h('span', { class: 'spin' }) : icon('arrow'));
}

async function submit(raw) {
  const q = raw.trim();
  if (!q) return;
  state.resultFilter = '';
  state.minTracks = 0;
  setBusy(true);
  try {
    if (looksURL(q)) {
      const url = /^https?:/i.test(q) ? q : `https://${q}`;
      if (!isYT(url)) { state.results = { q, error: t('linkBad') }; return; }
      state.results = { q, loading: true }; paintResults();
      const r = await api(`resolve?url=${encodeURIComponent(url)}`);
      state.results = { q, items: [r], direct: true };
    } else {
      state.results = { q, loading: true }; paintResults();
      state.results = { q, items: (await api(`search?q=${encodeURIComponent(q)}`)).results };
      enrich(state.results);
    }
  } catch (e) {
    if (e.message !== 'unauthorized') state.results = { q, error: `${t('searchFail')}: ${e.message}` };
  } finally {
    setBusy(false);
    paintResults();
  }
}

/** Titelanzahl und Laufzeit stehen nicht in der YouTube-Suche: pro Treffer nachladen (3 parallel). */
function enrich(res) {
  const queue = res.items.filter((i) => i.seconds == null);
  const worker = async () => {
    for (let it; (it = queue.shift()); ) {
      if (state.results !== res) return;
      try {
        const r = await api(`resolve?url=${encodeURIComponent(it.url)}`);
        it.count = r.count ?? it.count; it.seconds = r.seconds ?? 0;
        if (!it.thumbnail) it.thumbnail = r.thumbnail;
      } catch (e) { if (e.message === 'unauthorized') return; it.seconds = 0; }
      if (state.results === res) paintResults();
    }
  };
  for (let i = 0; i < 3; i++) worker();
}

function paintResults() {
  const box = document.getElementById('results');
  if (!box) return;
  const r = state.results;
  box.hidden = !r;
  if (!r) return;
  if (r.loading) { box.replaceChildren(h('p', { class: 'empty' }, t('searching'))); return; }
  if (r.error) { box.replaceChildren(h('div', { class: 'err-box' }, r.error)); return; }

  const known = r.items.some((i) => i.count != null);
  const q = state.resultFilter.trim().toLowerCase();
  const shown = r.items.filter((i) =>
    (!q || `${i.title} ${i.channel}`.toLowerCase().includes(q)) && (!state.minTracks || i.count == null || i.count >= state.minTracks));

  const focused = document.activeElement?.id === 'rf';
  const filterInput = h('input', { id: 'rf', type: 'search', placeholder: t('filter'), 'aria-label': t('filter'), value: state.resultFilter,
    oninput: (e) => { state.resultFilter = e.target.value; paintResults(); } });
  const bar = h('div', { class: 'bar' },
    h('h3', {}, r.direct ? '' : t('hits', shown.length, r.q)),
    !r.direct && r.items.length > 1 && h('label', { class: 'field' }, icon('search'), filterInput),
    !r.direct && known && h('div', { class: 'chips' }, [0, 10, 50, 100].map((n) =>
      h('button', { class: `chip${state.minTracks === n ? ' on' : ''}`, type: 'button', onclick: () => { state.minTracks = n; paintResults(); } }, n ? t('minTracks', n) : t('all')))),
  );

  const grid = shown.length
    ? h('div', { class: 'grid' }, shown.map((it, n) => {
        const have = hasUrl(it.url);
        return h('article', { class: 'card', style: `--n:${Math.min(n, 12)}` },
          thumb(it.thumbnail, it.title, it.count),
          h('div', { class: 'meta' }, h('div', { class: 't', title: it.title }, it.title), h('div', { class: 's' }, it.channel), h('div', { class: `s st${it.seconds == null ? ' wait' : ''}` }, stats(it) || (it.seconds == null ? '…' : ''))),
          h('button', { class: 'btn sm', type: 'button', title: t('queue'), onclick: () => queueOnEcho({ url: it.url, title: it.title }) }, icon('list'), t('queue')),
          have
            ? h('span', { class: 'tag', style: 'margin-left:4px;align-self:flex-start' }, icon('check'), t('have'))
            : h('button', { class: 'btn sm soft', type: 'button', onclick: () => openEditor({ name: it.title, url: it.url, thumbnail: it.thumbnail, count: it.count, seconds: it.seconds, synonyms: [] }) }, icon('plus'), t('adopt')));
      }))
    : h('div', { class: 'empty' }, h('b', {}, t('none')), t('noneSub'));
  box.replaceChildren(bar, grid);
  if (focused) { const f = document.getElementById('rf'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
}

/* ---------- Eigene Playlists ---------- */

function renderMine() {
  const box = document.getElementById('mine');
  if (!box || !state.doc) return;
  const d = state.doc;
  const q = state.listFilter.trim().toLowerCase();
  const items = d.playlists.filter((p) => !q || `${p.name} ${p.synonyms.join(' ')}`.toLowerCase().includes(q));
  const focused = document.activeElement?.id === 'lf';

  const lf = h('input', { id: 'lf', type: 'search', placeholder: t('mineFilter'), 'aria-label': t('mineFilter'), value: state.listFilter,
    oninput: (e) => { state.listFilter = e.target.value; renderMine(); } });

  const rows = items.length
    ? h('div', { class: 'rows' }, items.map((p, n) => h('div', { class: 'row', style: `--n:${Math.min(n, 12)}` },
        thumb(p.thumbnail, p.name),
        h('div', { style: 'min-width:0' },
          h('div', { class: 'name' }, p.name, d.default === p.key && h('span', { class: 'tag' }, icon('star'), t('def'))),
          stats(p) && h('div', { class: 'stats' }, stats(p)),
          h('div', { class: 'syn' }, p.synonyms.length ? p.synonyms.map((s) => h('span', {}, s)) : h('span', { class: 'none' }, t('noSyn')))),
        h('div', { class: 'acts' },
          h('button', { class: 'ib', title: t('queue'), 'aria-label': t('queue'), onclick: () => queueOnEcho({ key: p.key }) }, icon('list')),
          h('button', { class: `ib${d.default === p.key ? ' on' : ''}`, title: t('makeDef'), 'aria-label': t('makeDef'), 'aria-pressed': d.default === p.key, onclick: () => persist({ ...d, default: p.key }) }, icon('star')),
          h('button', { class: 'ib', title: t('edit'), 'aria-label': t('edit'), onclick: () => openEditor(p) }, icon('edit')),
          h('button', { class: 'ib del', title: t('del'), 'aria-label': t('del'), onclick: () => remove(p) }, icon('trash'))))))
    : h('div', { class: 'empty' }, h('b', {}, d.playlists.length ? t('noMatch') : t('emptyMine')), !d.playlists.length && t('emptyMineSub'));

  const inv = h('input', { value: d.invocationName, 'aria-label': t('invocation'), maxlength: 50, spellcheck: 'false',
    onchange: (e) => {
      const v = e.target.value.trim().toLowerCase();
      if (/^[a-zäöüß'. ]{2,50}$/.test(v) && v !== d.invocationName) persist({ ...d, invocationName: v });
      else e.target.value = d.invocationName;
    } });

  box.replaceChildren(
    h('div', { class: 'head' }, h('h2', {}, t('mine'), h('span', { class: 'count' }, d.playlists.length)),
      d.playlists.length > 4 && h('label', { class: 'field' }, icon('search'), lf)),
    rows,
    h('div', { class: 'foot' }, h('span', {}, t('invocation')), h('label', { class: 'field' }, inv)),
  );
  if (focused) { const f = document.getElementById('lf'); f?.focus(); f?.setSelectionRange(f.value.length, f.value.length); }
}

async function queueOnEcho(body) {
  try {
    await api('queue', { method: 'POST', body });
    toast(t('queued', state.doc.invocationName));
  } catch (e) { if (e.message !== 'unauthorized') toast(`${t('failed')}: ${e.message}`, { bad: true }); }
}

function remove(p) {
  const before = state.doc;
  const next = { ...before, playlists: before.playlists.filter((x) => x.key !== p.key) };
  if (!next.playlists.length) return toast(`${t('failed')}: min. 1`, { bad: true });
  if (before.default === p.key) next.default = next.playlists[0].key;
  persist(next);
  toast(t('removed', p.name), { action: t('undo'), onAction: () => persist(before), ms: 7000 });
}

function renderNotice() {
  const box = document.getElementById('notice');
  if (!box) return;
  const copy = (loc) => async () => {
    try {
      const model = await api(`model/${loc}`);
      await navigator.clipboard.writeText(JSON.stringify(model, null, 2));
      toast(t('copied'));
    } catch (e) { if (e.message !== 'unauthorized') toast(`${t('failed')}: ${e.message}`, { bad: true }); }
  };
  box.replaceChildren(...(state.modelDirty ? [h('div', { class: 'notice' },
    h('p', {}, state.built === false ? t('modelNoteFail') : t('modelNote')),
    h('div', { class: 'locs' }, ['de-DE', 'en-US', 'es-ES', 'fr-FR', 'it-IT'].map((l) => h('button', { class: 'btn sm', onclick: copy(l) }, t('modelCopy', l)))),
    h('button', { class: 'btn sm', onclick: () => { state.modelDirty = false; store.set('at-model-dirty', '0'); renderNotice(); } }, t('modelDone')))] : []));
}

/* ---------- Editor ---------- */

function openEditor(p) {
  const isNew = !p.key;
  const draft = { name: p.name || '', synonyms: [...(p.synonyms || [])], url: p.url || '', thumbnail: p.thumbnail || '', count: p.count ?? null, seconds: p.seconds ?? null, makeDefault: !isNew && state.doc.default === p.key };
  const dlg = h('dialog');
  let preview = h('div');
  const note = h('p', { class: 'fnote' });
  const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, t('save'));

  const paintPreview = () => { const n = thumb(draft.thumbnail, draft.name || '?'); preview.replaceWith(n); preview = n; };

  const name = h('input', { value: draft.name, maxlength: 60, 'aria-label': t('name'), oninput: (e) => { draft.name = e.target.value; validate(); } });
  const pills = h('div', { class: 'in' });
  const synInput = h('input', { placeholder: t('synPh'), 'aria-label': t('syn'),
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addSyn(); }
      else if (e.key === 'Backspace' && !synInput.value && draft.synonyms.length) { draft.synonyms.pop(); paintSyn(); }
    },
    onblur: () => addSyn() });
  const addSyn = () => {
    const v = synInput.value.replace(/,/g, '').trim().toLowerCase();
    synInput.value = '';
    if (v && !draft.synonyms.includes(v)) { draft.synonyms.push(v); paintSyn(); synInput.focus(); }
  };
  const paintSyn = () => pills.replaceChildren(
    ...draft.synonyms.map((s, i) => h('span', { class: 'pill' }, s, h('button', { type: 'button', 'aria-label': `${t('del')} ${s}`, onclick: () => { draft.synonyms.splice(i, 1); paintSyn(); } }, icon('close')))),
    synInput);
  paintSyn();

  let resolved = draft.thumbnail && draft.seconds != null ? draft.url : '';
  const url = h('input', { value: draft.url, inputmode: 'url', spellcheck: 'false', 'aria-label': t('link'), placeholder: 'https://www.youtube.com/playlist?list=…',
    oninput: (e) => { draft.url = e.target.value; validate(); },
    onchange: () => lookup(draft.url.trim()) });

  // Thumbnail (und ggf. Name) aus YouTube übernehmen
  async function lookup(v, quiet) {
    if (!isYT(v) || v === resolved) return;
    resolved = v;
    if (!quiet) { note.className = 'fnote'; note.textContent = t('loading'); }
    try {
      const r = await api(`resolve?url=${encodeURIComponent(v)}`);
      if (draft.url.trim() !== v) return;
      draft.url = r.url; url.value = r.url; resolved = r.url;
      if (r.thumbnail) draft.thumbnail = r.thumbnail;
      draft.count = r.count; draft.seconds = r.seconds;
      if (!draft.name.trim() && r.title) { draft.name = r.title; name.value = r.title; }
      paintPreview(); validate();
      if (!quiet) note.textContent = t('loaded', r.title || r.id);
    } catch (e) { if (e.message !== 'unauthorized' && !quiet) note.textContent = t('loadFail'); }
  }

  const validate = () => {
    const okUrl = isYT(draft.url);
    const dup = okUrl && listId(draft.url) !== listId(p.url || '') && hasUrl(draft.url, p.key);
    if (draft.url.trim() && !okUrl) { note.className = 'fnote bad'; note.textContent = t('linkBad'); }
    else if (dup) { note.className = 'fnote bad'; note.textContent = t('linkDup'); }
    else if (note.classList.contains('bad')) { note.className = 'fnote'; note.textContent = ''; }
    saveBtn.disabled = !(okUrl && !dup && draft.name.trim());
  };

  const defBox = h('input', { type: 'checkbox', checked: draft.makeDefault, onchange: (e) => { draft.makeDefault = e.target.checked; } });

  const form = h('form', { class: 'sheet', method: 'dialog', onsubmit: (e) => {
    e.preventDefault();
    addSyn();
    if (saveBtn.disabled) return;
    const d = state.doc;
    const entry = { key: p.key || uniqueKey(draft.name), name: draft.name.trim(), synonyms: draft.synonyms, url: draft.url.trim(), thumbnail: draft.thumbnail, count: draft.count, seconds: draft.seconds };
    const playlists = isNew ? [...d.playlists, entry] : d.playlists.map((x) => (x.key === p.key ? entry : x));
    persist({ ...d, playlists, default: draft.makeDefault ? entry.key : d.default });
    if (isNew) toast(t('added', entry.name));
    dlg.close();
  } },
    h('header', {}, preview, h('h2', {}, t('editTitle')), h('button', { class: 'ib', type: 'button', 'aria-label': t('close'), onclick: () => dlg.close() }, icon('close'))),
    h('label', { class: 'lbl' }, t('name'), h('div', { class: 'in', style: 'margin-top:6px' }, name)),
    h('label', { class: 'lbl' }, t('syn'), ' ', h('small', {}, `· ${t('synHint')}`)), pills,
    h('label', { class: 'lbl' }, t('link'), h('div', { class: 'in', style: 'margin-top:6px' }, url)),
    note,
    h('label', { class: 'check' }, defBox, t('makeDefToggle')),
    h('div', { class: 'btns' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, t('cancel')), saveBtn));

  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  paintPreview();
  validate();
  dlg.showModal();
  (isNew ? synInput : name).focus();
  lookup(draft.url.trim(), true);
}

/* ---------- Start ---------- */

const tried = new Set();
/** Playlists ohne Vorschaubild: einmal pro Sitzung von YouTube nachladen und speichern. */
async function backfillThumbs() {
  for (const p of state.doc.playlists.filter((x) => !x.thumbnail || x.seconds == null)) {
    if (tried.has(p.key) || !isYT(p.url)) continue;
    tried.add(p.key);
    try {
      const r = await api(`resolve?url=${encodeURIComponent(p.url)}`);
      const d = state.doc;
      await persist({ ...d, playlists: d.playlists.map((x) => (x.key === p.key ? { ...x, thumbnail: x.thumbnail || r.thumbnail || '', count: r.count, seconds: r.seconds } : x)) });
    } catch (e) { if (e.message === 'unauthorized') return; }
  }
}

async function start() {
  try {
    state.doc = await api('playlists');
    renderApp();
    backfillThumbs();
  } catch (e) {
    if (e.message !== 'unauthorized') $app.replaceChildren(h('div', { class: 'shell' }, topbar(false), h('div', { class: 'tile' }, h('div', { class: 'err-box' }, e.message))));
  }
}

async function boot() {
  document.documentElement.lang = lang;
  try {
    const s = await api('session');
    if (s.ok) {
      if (state.doc) renderApp(); else await start();
    } else renderLogin();
  } catch { renderLogin(); }
}

boot();
