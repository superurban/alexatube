import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRequest } from '../src/query.js';

const de = (t) => parseRequest(t, 'de-DE');
const pick = ({ q, kind, playlist, shuffle, episode, pick: p }) => ({ q, kind, playlist, shuffle, episode, pick: p });
const R = (over) => ({ q: '', kind: null, playlist: false, shuffle: false, episode: null, pick: null, ...over });

test('German: plain names stay untouched (also leading articles of band names)', () => {
  assert.deepEqual(pick(de('Parcels')), R({ q: 'Parcels' }));
  assert.deepEqual(pick(de('die ärzte')), R({ q: 'die ärzte' }));
  assert.deepEqual(pick(de('Workout')), R({ q: 'Workout' }));
});

test('German: verbs, fillers and "von youtube" are removed', () => {
  assert.equal(de('ich möchte bitte mal Queen hören').q, 'Queen');
  assert.equal(de('von youtube Daft Punk').q, 'Daft Punk');
  assert.equal(de('leg mal Parcels auf').q, 'Parcels');
});

test('German: keywords', () => {
  assert.deepEqual(pick(de('die Playlist Sports')), R({ q: 'Sports', playlist: true }));
  assert.deepEqual(pick(de('Sport gemischt')), R({ q: 'Sport', shuffle: true }));
  assert.deepEqual(pick(de('playlist lofi beats zufällig')), R({ q: 'lofi beats', playlist: true, shuffle: true }));
  assert.deepEqual(pick(de('musik')), R({ kind: 'music' }));
  assert.deepEqual(pick(de('mach musik an')), R({ kind: 'music' }));
  assert.deepEqual(pick(de('etwas von Queen')), R({ q: 'Queen', kind: 'music' }));
  assert.deepEqual(pick(de('hörspiel')), R({ kind: 'audiobook' }));
  assert.deepEqual(pick(de('Benjamin Blümchen hörspiel')), R({ q: 'Benjamin Blümchen', kind: 'audiobook' }));
});

test('German: episodes with digits or number words', () => {
  assert.deepEqual(
    pick(de('spiele hörspiel die drei fragezeichen folge hundertfünfundzwanzig')),
    R({ q: 'die drei fragezeichen', kind: 'audiobook', episode: 125 }),
  );
  // "Folge N" makes it an audio drama even without the word
  assert.deepEqual(pick(de('die drei Fragezeichen Folge 12')), R({ q: 'die drei Fragezeichen', kind: 'audiobook', episode: 12 }));
  assert.equal(de('TKKG folge einundzwanzig').episode, 21);
  assert.equal(de('TKKG folge zwölf').episode, 12);
});

test('German: number picks only when nothing else is said', () => {
  assert.equal(de('nummer drei').pick, 3);
  assert.equal(de('Titel 5').pick, 5);
  assert.equal(de('spiele nummer 2').pick, 2);
  assert.equal(de('Titel').kind, 'music');
  assert.equal(de('nummer 5 von beethoven').pick, null);
});

test('English and fallback locale', () => {
  assert.deepEqual(pick(parseRequest('play some queen', 'en-US')), R({ q: 'queen' }));
  assert.deepEqual(
    pick(parseRequest('audio drama the three investigators episode twenty five', 'en-US')),
    R({ q: 'the three investigators', kind: 'audiobook', episode: 25 }),
  );
  assert.deepEqual(pick(parseRequest('the playlist chill shuffled', 'en-US')), R({ q: 'chill', playlist: true, shuffle: true }));
  assert.equal(parseRequest('random access memories', 'en-US').q, 'random access memories');
  assert.equal(parseRequest('Parcels', 'xx-XX').q, 'Parcels');
});
