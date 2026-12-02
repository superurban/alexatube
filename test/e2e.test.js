import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alexatube-'));
const PORT = 3911;
const base = `http://127.0.0.1:${PORT}`;
let server;

fs.writeFileSync(
  path.join(tmp, 'playlists.json'),
  JSON.stringify({ default: 'sport', playlists: { sport: { name: 'Sport', synonyms: ['workout'], url: 'x' } } }),
);

before(async () => {
  fs.chmodSync(path.join(here, 'fake-ytdlp.sh'), 0o755);
  server = spawn('node', [path.join(here, '../src/server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      BASE_URL: base,
      AUDIO_SECRET: 'test-secret-test-secret',
      ALEXA_VERIFY: 'false',
      YTDLP_BIN: path.join(here, 'fake-ytdlp.sh'),
      YTDLP_AUTO_UPDATE: 'false',
      YTDLP_ARGS: '',
      PLAYLISTS_FILE: path.join(tmp, 'playlists.json'),
      CACHE_DIR: path.join(tmp, 'cache'),
      DATA_DIR: path.join(tmp, 'data'),
      ADMIN_PASSWORD: 'admin-pass',
      TLS_PORT: '0',
    },
    stdio: 'inherit',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base + '/healthz')).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not start');
});
after(() => server.kill());

const envelope = (request, attributes = {}) => ({
  version: '1.0',
  session: { new: true, attributes, sessionId: 's', application: { applicationId: 'a' }, user: { userId: 'u1' } },
  context: { System: { application: { applicationId: 'a' }, user: { userId: 'u1' }, device: { deviceId: 'd' } } },
  request: { requestId: 'r', timestamp: new Date().toISOString(), locale: 'de-DE', ...request },
});
const send = async (request, attributes) =>
  (await fetch(base + '/alexa', { method: 'POST', body: JSON.stringify(envelope(request, attributes)), headers: { 'content-type': 'application/json' } })).json();
const intent = (name, slots = {}, attributes) =>
  send({ type: 'IntentRequest', intent: { name, confirmationStatus: 'NONE', slots } }, attributes);
const slot = (name, value) => ({ [name]: { name, value, confirmationStatus: 'NONE' } });
const directive = (res) => res.response.directives?.[0];

// Web admin (the test server sits behind a "proxy": x-forwarded-proto marks the request as HTTPS)
let adminCookie = '';
const adminOn = true;
async function admin(method, route, body) {
  const headers = { 'content-type': 'application/json', 'x-forwarded-proto': 'https', cookie: adminCookie };
  const res = await fetch(`${base}/admin/api${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (route === '/login') adminCookie = (res.headers.get('set-cookie') || '').split(';')[0];
  return res;
}

test('Launch ohne gemerkten Stand fragt nach Musik oder Hörspiel', async () => {
  const res = await send({ type: 'LaunchRequest' });
  assert.match(res.response.outputSpeech.ssml, /Musik oder ein Hörspiel/);
  assert.equal(res.response.shouldEndSession, false);
  assert.equal(res.sessionAttributes.awaiting, 'kind');
});

test('Playlist ohne Namen spielt Default-Playlist, Audio-URL ist abrufbar (mit Range)', async () => {
  const res = await intent('PlayPlaylistIntent');
  const d = directive(res);
  assert.equal(d.type, 'AudioPlayer.Play');
  assert.equal(d.audioItem.stream.token, 'aaaaaaaaaaa');
  assert.match(res.response.outputSpeech.ssml, /Sport/);

  const url = d.audioItem.stream.url;
  const full = await fetch(url);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'audio/mpeg');
  const range = await fetch(url, { headers: { Range: 'bytes=0-99' } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 100);
});

test('audio URL without valid signature is rejected', async () => {
  assert.equal((await fetch(`${base}/audio/aaaaaaaaaaa.mp3?sig=falsch`)).status, 403);
});

test('next/previous, private videos are skipped, end without loop', async () => {
  assert.equal(directive(await intent('AMAZON.NextIntent')).audioItem.stream.token, 'bbbbbbbbbbb');
  assert.equal(directive(await intent('AMAZON.NextIntent')).audioItem.stream.token, 'ddddddddddd');
  const end = await intent('AMAZON.NextIntent');
  assert.equal(directive(end).type, 'AudioPlayer.Stop');
  assert.equal(directive(await intent('AMAZON.PreviousIntent')).audioItem.stream.token, 'bbbbbbbbbbb');
});

test('NearlyFinished enqueues the next track', async () => {
  await send({ type: 'AudioPlayer.PlaybackStarted', token: 'aaaaaaaaaaa', offsetInMilliseconds: 0 });
  const d = directive(await send({ type: 'AudioPlayer.PlaybackNearlyFinished', token: 'aaaaaaaaaaa', offsetInMilliseconds: 2900 }));
  assert.equal(d.playBehavior, 'ENQUEUE');
  assert.equal(d.audioItem.stream.token, 'bbbbbbbbbbb');
  assert.equal(d.audioItem.stream.expectedPreviousToken, 'aaaaaaaaaaa');
});

test('Pause speichert die Position, Resume setzt dort fort', async () => {
  await send({ type: 'AudioPlayer.PlaybackStarted', token: 'bbbbbbbbbbb', offsetInMilliseconds: 0 });
  assert.equal(directive(await intent('AMAZON.PauseIntent')).type, 'AudioPlayer.Stop');
  await send({ type: 'AudioPlayer.PlaybackStopped', token: 'bbbbbbbbbbb', offsetInMilliseconds: 1500 });
  const d = directive(await intent('AMAZON.ResumeIntent'));
  assert.equal(d.audioItem.stream.token, 'bbbbbbbbbbb');
  assert.equal(d.audioItem.stream.offsetInMilliseconds, 1500);
});

test('Playlist per Synonym-Slot, gemischt', async () => {
  const res = await intent('PlayShuffledIntent', { playlist: { name: 'playlist', value: 'Workout', confirmationStatus: 'NONE' } });
  assert.equal(directive(res).type, 'AudioPlayer.Play');
  assert.match(res.response.outputSpeech.ssml, /gemischt/);
});

test('„Playlist <unbekannt>“ sucht eine passende YouTube-Playlist und spielt sie', async () => {
  const res = await intent('PlayPlaylistIntent', { playlist: { name: 'playlist', value: 'Lofi', confirmationStatus: 'NONE' } });
  assert.equal(directive(res).type, 'AudioPlayer.Play');
  assert.match(res.response.outputSpeech.ssml, /Playlist Lofi Beats zum Lernen gefunden/);
});

test('„spiele <Name>“ (PlayMusicIntent): bekannte Playlist auch mit Tippfehler, sonst YouTube-Suche mit Titelansage', async () => {
  const known = await intent('PlayMusicIntent', slot('query', 'die Playlist Sports'));
  assert.equal(directive(known).type, 'AudioPlayer.Play');
  assert.match(known.response.outputSpeech.ssml, /Ich spiele Sport/);
  const art = await intent('PlayMusicIntent', slot('query', 'Parcels'));
  assert.match(art.response.outputSpeech.ssml, /Ergebnisse für Parcels: Treffer Eins/);
});

test('„suche die Playlist …“ spielt die gefundene Playlist', async () => {
  const res = await intent('SearchPlaylistIntent', slot('query', 'workout hits'));
  assert.equal(directive(res).type, 'AudioPlayer.Play');
  assert.match(res.response.outputSpeech.ssml, /Playlist Lofi Beats zum Lernen/);
});

test('PickIntent: nur ein Name; letzte Suchen kommen als Dynamic Entities zurück', async () => {
  const sport = await intent('PickIntent', slot('playlist', 'Workout'));
  assert.match(sport.response.outputSpeech.ssml, /Ich spiele Sport/);
  const open = await intent('NewChoiceIntent');
  const d = open.response.directives.find((x) => x.type === 'Dialog.UpdateDynamicEntities');
  assert.equal(d.updateBehavior, 'REPLACE');
  const values = d.types[0].values;
  assert.equal(d.types[0].name, 'PLAYLIST_NAME');
  assert.ok(values.some((v) => v.id === 'sport' && v.name.synonyms.includes('workout')));
  assert.ok(values.some((v) => v.id === 'q:Parcels'));
  // recent search chosen via its dynamic entity id
  const r = await intent('PickIntent', { playlist: { name: 'playlist', value: 'Parcels', confirmationStatus: 'NONE',
    resolutions: { resolutionsPerAuthority: [{ status: { code: 'ER_SUCCESS_MATCH' }, values: [{ value: { name: 'Parcels', id: 'q:Parcels' } }] }] } } });
  assert.match(r.response.outputSpeech.ssml, /Parcels/);
});

test('Admin „Auf Echo“: Wunsch wird beim nächsten Launch gespielt', async () => {
  assert.equal((await admin('POST', '/login', { password: 'admin-pass' })).status, 200);
  const queued = await admin('POST', '/queue', { key: 'sport' });
  assert.equal(queued.status, 200);
  const launch = await send({ type: 'LaunchRequest' });
  assert.equal(directive(launch).type, 'AudioPlayer.Play');
  assert.match(launch.response.outputSpeech.ssml, /Ich spiele Sport/);
  assert.equal((await admin('POST', '/queue', { key: 'nope' })).status, 400);
});

test('Suche spielt YouTube-Treffer als Warteschlange, Shuffle-Aus stellt sie wieder her', async () => {
  await intent('AMAZON.ShuffleOffIntent');
  const res = await intent('SearchIntent', { query: { name: 'query', value: 'lofi beats', confirmationStatus: 'NONE' } });
  assert.equal(directive(res).type, 'AudioPlayer.Play');
  assert.match(res.response.outputSpeech.ssml, /lofi beats/);
  assert.equal(directive(res).audioItem.stream.token, 'sssssssssss');
  assert.equal(directive(await intent('AMAZON.NextIntent')).audioItem.stream.token, 'ttttttttttt');
  await intent('AMAZON.ShuffleOnIntent');
  await intent('AMAZON.ShuffleOffIntent');
  assert.equal(directive(await intent('AMAZON.PreviousIntent')).audioItem.stream.token, 'sssssssssss');
});

test('Suche ohne Stichwort fragt nach', async () => {
  const res = await intent('SearchIntent');
  assert.match(res.response.outputSpeech.ssml, /Wonach/);
  assert.equal(res.response.shouldEndSession, false);
});

test('„etwas anderes“ fragt neu, Antwort auf die Musik-Frage startet die Suche', async () => {
  const k = await intent('NewChoiceIntent');
  assert.equal(k.sessionAttributes.awaiting, 'kind');
  const q = { sessionAttributes: { awaiting: 'music' } };
  const res = await intent('ChooseIntent', slot('query', 'queen'), q.sessionAttributes);
  assert.equal(directive(res).type, 'AudioPlayer.Play');
  assert.match(res.response.outputSpeech.ssml, /queen/);
});

test('Hörspiel: fragt nach Serie, schlägt 5 Folgen vor, Nummer spielt Folge und Folgefolgen', async () => {
  const q = await intent('PlayAudiobookIntent');
  assert.match(q.response.outputSpeech.ssml, /Welches Hörspiel/);
  const s = await intent('ChooseIntent', slot('query', 'Testserie'), q.sessionAttributes);
  assert.equal(s.sessionAttributes.awaiting, 'episode');
  assert.equal(s.response.shouldEndSession, false);
  assert.equal((s.response.outputSpeech.ssml.match(/Folge \d/g) || []).length, 5);

  const p = await intent('EpisodeIntent', slot('number', '3'), s.sessionAttributes);
  assert.equal(directive(p).audioItem.stream.token, 'eeeeeeeeee3');
  assert.match(p.response.outputSpeech.ssml, /Folge 3/);
  assert.equal(directive(await intent('AMAZON.NextIntent')).audioItem.stream.token, 'eeeeeeeeee4');
});

test('Hörspiel direkt per Name, zufällige Folge, unbekannte Folge fragt erneut', async () => {
  const s = await intent('PlayAudiobookIntent', slot('series', 'Testserie'));
  assert.equal(s.sessionAttributes.awaiting, 'episode');

  const miss = await intent('EpisodeIntent', slot('number', '99'), s.sessionAttributes);
  assert.match(miss.response.outputSpeech.ssml, /Folge 99 habe ich nicht gefunden/);
  assert.equal(miss.sessionAttributes.awaiting, 'episode');

  const more = await intent('MoreEpisodesIntent', {}, s.sessionAttributes);
  assert.equal(more.sessionAttributes.awaiting, 'episode');

  const rnd = await intent('RandomEpisodeIntent', {}, s.sessionAttributes);
  assert.match(directive(rnd).audioItem.stream.token, /^eeeeeeeeee[1-6]$/);
});

test('Launch und Stichwort „Musik“/„Hörspiel“ machen beim gemerkten Stand weiter', async () => {
  // Hörspiel läuft (Folge 2), wird pausiert
  const s = await intent('PlayAudiobookIntent', slot('series', 'Testserie'));
  await intent('EpisodeIntent', slot('number', '2'), s.sessionAttributes);
  await send({ type: 'AudioPlayer.PlaybackStopped', token: 'eeeeeeeeee2', offsetInMilliseconds: 1200 });
  // dazwischen Musik
  await intent('PlayMusicIntent', slot('query', 'Parcels'));
  assert.equal(directive(await intent('PlayMusicIntent')).type, 'AudioPlayer.Play');

  const hb = await intent('PlayAudiobookIntent');
  assert.equal(directive(hb).audioItem.stream.token, 'eeeeeeeeee2');
  assert.match(hb.response.outputSpeech.ssml, /Weiter mit/);

  const music = await intent('PlayMusicIntent');
  assert.match(music.response.outputSpeech.ssml, /Weiter mit Suche: Parcels/);

  // Launch fragt zuerst; die Sitzung bleibt offen, „ja“ macht weiter, ein Name startet etwas anderes
  const launch = await send({ type: 'LaunchRequest' });
  assert.ok(!launch.response.directives?.some((d) => d.type.startsWith('AudioPlayer')));
  assert.equal(launch.response.shouldEndSession, false);
  assert.match(launch.response.outputSpeech.ssml, /Zuletzt lief/);
  const yes = await intent('AMAZON.YesIntent', {}, launch.sessionAttributes);
  assert.equal(directive(yes).type, 'AudioPlayer.Play');
  assert.match(yes.response.outputSpeech.ssml, /Ich mache weiter mit/);
  const other = await intent('PlayMusicIntent', slot('query', 'Queen'), launch.sessionAttributes);
  assert.equal(directive(other).type, 'AudioPlayer.Play');
});

test('Antworten folgen der Locale des Requests', async () => {
  const say = async (locale) => (await send({ type: 'IntentRequest', locale, intent: { name: 'NewChoiceIntent', confirmationStatus: 'NONE', slots: {} } })).response.outputSpeech.ssml;
  assert.match(await say('en-US'), /music or an audio drama/);
  assert.match(await say('es-ES'), /música o un radioteatro/);
  assert.match(await say('fr-FR'), /musique ou une pièce radiophonique/);
  assert.match(await say('it-IT'), /musica o un radiodramma/);
  assert.match(await say('de-DE'), /Musik oder ein Hörspiel/);
});

const sig = (id) => crypto.createHmac('sha256', 'test-secret-test-secret').update(id).digest('hex').slice(0, 32);

test('audio is streamed while it downloads; the cached copy is identical; broken videos give 502', async () => {
  const url = `${base}/audio/zzzzzzzzzzz.mp3?sig=${sig('zzzzzzzzzzz')}`;
  const first = await fetch(url);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'audio/mpeg');
  const streamed = Buffer.from(await first.arrayBuffer());
  assert.ok(streamed.length > 1000);
  const cached = Buffer.from(await (await fetch(url)).arrayBuffer());
  assert.ok(streamed.equals(cached));
  assert.equal((await fetch(`${base}/audio/failfailfai.mp3?sig=${sig('failfailfai')}`)).status, 502);
});

test('a track that cannot be loaded is skipped, the announcement names the played one', async () => {
  const r = await intent('SearchIntent', slot('query', 'kaputt'));
  assert.equal(directive(r).audioItem.stream.token, 'sssssssssss');
  assert.match(r.response.outputSpeech.ssml, /Treffer Eins/);
});

test('keywords in free text: shuffle, audio drama with episode, picking by number', async () => {
  const sh = await intent('PlayMusicIntent', slot('query', 'Sport gemischt'));
  assert.match(sh.response.outputSpeech.ssml, /Ich spiele Sport gemischt/);

  const ep = await intent('PlayMusicIntent', slot('query', 'hörspiel Testserie folge drei'));
  assert.equal(directive(ep).audioItem.stream.token, 'eeeeeeeeee3');
  // a number outside the dialog jumps to that episode of the running series
  assert.equal(directive(await intent('EpisodeIntent', slot('number', '5'))).audioItem.stream.token, 'eeeeeeeeee5');

  await intent('SearchIntent', slot('query', 'Parcels'));
  const n = await intent('EpisodeIntent', slot('number', '2'));
  assert.equal(directive(n).audioItem.stream.token, 'ttttttttttt');
  assert.match(n.response.outputSpeech.ssml, /Nummer 2: Treffer Zwei/);
  const bad = await intent('ChooseIntent', slot('query', 'nummer 9'));
  assert.match(bad.response.outputSpeech.ssml, /Nummer 9 gibt es hier nicht/);
});

test('slow search: answers in time, asks to retry, "ja" plays the finished result', async () => {
  const t0 = Date.now();
  const r = await intent('SearchIntent', slot('query', 'langsam'));
  assert.ok(Date.now() - t0 < 7000, 'answer within the Alexa limit');
  assert.match(r.response.outputSpeech.ssml, /dauert noch etwas/);
  assert.equal(r.sessionAttributes.awaiting, 'retry');
  await new Promise((res) => setTimeout(res, 2500));
  const y = await intent('AMAZON.YesIntent', {}, r.sessionAttributes);
  assert.equal(directive(y).type, 'AudioPlayer.Play');
  assert.equal(directive(y).audioItem.stream.token, 'sssssssssss');
});

test('web admin: needs login', async () => {
  adminCookie = '';
  assert.equal((await admin('GET', '/playlists')).status, 401);
  assert.equal((await admin('POST', '/login', { password: 'falsch' })).status, 401);
});
