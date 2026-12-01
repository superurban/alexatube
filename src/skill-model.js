// Interaction models + skill manifest, generated from config/playlists.json and BASE_URL.
// Used by scripts/build-skill.js (npm run skill:build) and by the web admin (auto-build on save).
import fs from 'node:fs';
import path from 'node:path';
import { config, getPlaylists } from './config.js';

const STD = [
  'AMAZON.PauseIntent', 'AMAZON.ResumeIntent', 'AMAZON.NextIntent', 'AMAZON.PreviousIntent', 'AMAZON.StartOverIntent',
  'AMAZON.ShuffleOnIntent', 'AMAZON.ShuffleOffIntent', 'AMAZON.LoopOnIntent', 'AMAZON.LoopOffIntent', 'AMAZON.StopIntent',
  'AMAZON.CancelIntent', 'AMAZON.HelpIntent', 'AMAZON.NavigateHomeIntent', 'AMAZON.FallbackIntent', 'AMAZON.YesIntent', 'AMAZON.NoIntent',
];

// Sample utterances per locale. Intent names and slots are identical; only the spoken phrases differ.
const SAMPLES = {
  'de-DE': {
    PlayPlaylistIntent: ['spiele die playlist {playlist}','spiele playlist {playlist}','spiel die playlist {playlist}','starte die playlist {playlist}','starte playlist {playlist}','spiele eine playlist','starte die wiedergabe'],
    PlayShuffledIntent: ['spiele {playlist} gemischt','spiele {playlist} zufällig','spiele die playlist {playlist} gemischt','spiele die playlist {playlist} zufällig','mische {playlist}','mische die playlist {playlist}'],
    PlayMusicIntent: ['musik','spiele musik','ich möchte musik hören','ich will musik hören','musik abspielen','ich möchte etwas hören','musik {query}','spiele musik {query}','youtube musik {query}','spiele den song {query}','spiele das lied {query}','spiele den titel {query}','spiele {query}','spiel {query}','spiele etwas von {query}','spiele lieder von {query}','spiele musik von {query}','leg {query} auf','mach {query} an','spiele mal {query}'],
    SearchPlaylistIntent: ['suche die playlist {query}','suche eine playlist {query}','suche playlist {query}','suche eine playlist zu {query}','such nach der playlist {query}','finde die playlist {query}'],
    PickIntent: ['{playlist}'],
    NewChoiceIntent: ['etwas anderes','was anderes','etwas neues','etwas anderes hören','neue auswahl'],
    ListPlaylistsIntent: ['welche playlisten gibt es', 'welche playlisten kennst du', 'welche playlisten kennste', 'welche playlists gibt es', 'welche playlists hast du', 'welche playlists kennst du', 'playlisten', 'playlists', 'liste die playlists auf', 'was kannst du', 'was kann ich sagen', 'was kann ich hier tun', 'was kann ich hier machen', 'was kannst du alles'],
    PlayAudiobookIntent: ['hörspiel','ein hörspiel','spiele ein hörspiel','ich möchte ein hörspiel hören','ich will ein hörspiel hören','hörspiel {series}','youtube hörspiel {series}','spiele hörspiel {series}','spiele das hörspiel {series}','ich möchte das hörspiel {series} hören'],
    ChooseIntent: ['ich möchte {query} hören','ich will {query} hören','ich möchte {query}','ich will {query}','nimm {query}'],
    EpisodeIntent: ['{number}','folge {number}','die folge {number}','nummer {number}','episode {number}','spiele folge {number}','ich möchte folge {number} hören','titel {number}','titel nummer {number}','treffer {number}','track {number}','lied nummer {number}','spiele nummer {number}','spiele titel nummer {number}','nimm nummer {number}'],
    RandomEpisodeIntent: ['zufällig','irgendeine','irgendeine folge','egal','überrasch mich','such du eine aus','eine zufällige folge','zufällige folge'],
    MoreEpisodesIntent: ['andere vorschläge','andere folgen','neue vorschläge','weitere vorschläge','mehr vorschläge','noch mal'],
    SearchIntent: ['suche {query}','suche nach {query}','suche auf youtube nach {query}','suche bei youtube nach {query}','finde {query}','such {query}','such nach {query}','suche mir {query}','youtube suche {query}','spiele von youtube {query}'],
  },
  'en-US': {
    PlayPlaylistIntent: ['play the playlist {playlist}','play playlist {playlist}','start the playlist {playlist}','start playlist {playlist}','play a playlist','start playback'],
    PlayShuffledIntent: ['play {playlist} shuffled','play {playlist} on shuffle','play the playlist {playlist} shuffled','shuffle {playlist}','shuffle the playlist {playlist}'],
    PlayMusicIntent: ['music','play music','i want to listen to music','i would like to hear music','i want to hear something','music {query}','play music {query}','youtube music {query}','play the song {query}','play the track {query}','play {query}','play something by {query}','play songs by {query}','play music by {query}'],
    SearchPlaylistIntent: ['search the playlist {query}','search for a playlist {query}','search playlist {query}','find the playlist {query}','look for the playlist {query}'],
    PickIntent: ['{playlist}'],
    NewChoiceIntent: ['something else','something different','something new','a new choice','choose something else'],
    ListPlaylistsIntent: ['which playlists are there', 'which playlists do you know', 'which playlists do you have', 'list playlists', 'list my playlists', 'playlists', 'what can you do', 'what can I say', 'what can I do here'],
    PlayAudiobookIntent: ['audio drama','an audio drama','play an audio drama','i want to listen to an audio drama','i would like an audio drama','audio drama {series}','youtube audio drama {series}','play the audio drama {series}','i want to listen to the audio drama {series}'],
    ChooseIntent: ['i want to listen to {query}','i would like to hear {query}','i want {query}','i would like {query}','take {query}'],
    EpisodeIntent: ['{number}','episode {number}','the episode {number}','number {number}','play episode {number}','i want to listen to episode {number}','track {number}','track number {number}','result {number}','song number {number}','play number {number}','play track {number}'],
    RandomEpisodeIntent: ['random','any','any episode','whatever','surprise me','you choose','a random episode','random episode'],
    MoreEpisodesIntent: ['other suggestions','other episodes','new suggestions','more suggestions','again'],
    SearchIntent: ['search {query}','search for {query}','search youtube for {query}','look for {query}','find {query}','youtube search {query}','play from youtube {query}'],
  },
  'es-ES': {
    PlayPlaylistIntent: ['reproduce la lista {playlist}','pon la lista {playlist}','reproduce la playlist {playlist}','inicia la lista {playlist}','reproduce una lista','inicia la reproducción'],
    PlayShuffledIntent: ['reproduce {playlist} aleatoriamente','reproduce {playlist} en aleatorio','pon la lista {playlist} aleatoriamente','mezcla {playlist}','mezcla la lista {playlist}'],
    PlayMusicIntent: ['música','reproduce música','quiero escuchar música','me gustaría escuchar música','quiero oír algo','música {query}','reproduce música {query}','música de youtube {query}','reproduce la canción {query}','reproduce el tema {query}','reproduce {query}','pon {query}','reproduce algo de {query}','reproduce canciones de {query}'],
    SearchPlaylistIntent: ['busca la lista {query}','busca una lista {query}','busca la playlist {query}','encuentra la playlist {query}'],
    PickIntent: ['{playlist}'],
    NewChoiceIntent: ['otra cosa','algo diferente','algo nuevo','una nueva elección','elige otra cosa'],
    ListPlaylistsIntent: ['qué listas hay', 'qué listas conoces', 'qué listas tienes', 'lista las listas', 'listas de reproducción', 'qué puedes hacer', 'qué puedo decir', 'qué puedo hacer aquí'],
    PlayAudiobookIntent: ['radioteatro','un radioteatro','reproduce un radioteatro','quiero escuchar un radioteatro','me gustaría un radioteatro','radioteatro {series}','radioteatro de youtube {series}','reproduce el radioteatro {series}','quiero escuchar el radioteatro {series}'],
    ChooseIntent: ['quiero escuchar {query}','me gustaría oír {query}','quiero {query}','me gustaría {query}','elige {query}'],
    EpisodeIntent: ['{number}','episodio {number}','el episodio {number}','número {number}','reproduce el episodio {number}','quiero escuchar el episodio {number}','pista {number}','resultado {number}','reproduce el número {number}'],
    RandomEpisodeIntent: ['aleatorio','cualquiera','cualquier episodio','me da igual','sorpréndeme','elige tú','un episodio aleatorio','episodio aleatorio'],
    MoreEpisodesIntent: ['otras sugerencias','otros episodios','nuevas sugerencias','más sugerencias','otra vez'],
    SearchIntent: ['busca {query}','busca a {query}','busca en youtube {query}','busca {query} en youtube','encuentra {query}','búsqueda de youtube {query}','reproduce de youtube {query}'],
  },
  'fr-FR': {
    PlayPlaylistIntent: ['joue la playlist {playlist}','lance la playlist {playlist}','démarre la playlist {playlist}','joue une playlist','lance la lecture'],
    PlayShuffledIntent: ['joue {playlist} en aléatoire','joue {playlist} aléatoirement','joue la playlist {playlist} en aléatoire','mélange {playlist}','mélange la playlist {playlist}'],
    PlayMusicIntent: ['musique','joue de la musique','je voudrais écouter de la musique','je veux écouter de la musique','je voudrais entendre quelque chose','musique {query}','joue de la musique {query}','musique youtube {query}','joue la chanson {query}','joue le titre {query}','joue {query}','mets {query}','joue quelque chose de {query}','joue des chansons de {query}'],
    SearchPlaylistIntent: ['cherche la playlist {query}','cherche une playlist {query}','recherche la playlist {query}','trouve la playlist {query}'],
    PickIntent: ['{playlist}'],
    NewChoiceIntent: ['autre chose','quelque chose de différent','quelque chose de nouveau','un nouveau choix','choisis autre chose'],
    ListPlaylistsIntent: ['quelles playlists y a-t-il', 'quelles playlists connais-tu', 'quelles playlists as-tu', 'liste les playlists', 'playlists', 'que peux-tu faire', 'que puis-je dire', 'que puis-je faire ici'],
    PlayAudiobookIntent: ['pièce radiophonique','une pièce radiophonique','joue une pièce radiophonique','je voudrais écouter une pièce radiophonique','je veux écouter une pièce radiophonique','pièce radiophonique {series}','pièce radiophonique youtube {series}','joue la pièce radiophonique {series}','je voudrais écouter la pièce radiophonique {series}'],
    ChooseIntent: ['je voudrais écouter {query}','je veux écouter {query}','je voudrais {query}','je veux {query}','prends {query}'],
    EpisodeIntent: ['{number}','épisode {number}','l\'épisode {number}','numéro {number}','joue l\'épisode {number}','je voudrais écouter l\'épisode {number}','piste {number}','résultat {number}','joue le numéro {number}'],
    RandomEpisodeIntent: ['aléatoire','n\'importe lequel','n\'importe quel épisode','peu importe','surprends-moi','choisis toi-même','un épisode aléatoire','épisode aléatoire'],
    MoreEpisodesIntent: ['d\'autres suggestions','d\'autres épisodes','de nouvelles suggestions','plus de suggestions','encore une fois'],
    SearchIntent: ['cherche {query}','recherche {query}','cherche sur youtube {query}','cherche {query} sur youtube','trouve {query}','recherche youtube {query}','joue depuis youtube {query}'],
  },
  'it-IT': {
    PlayPlaylistIntent: ['riproduci la playlist {playlist}','metti la playlist {playlist}','avvia la playlist {playlist}','riproduci una playlist','avvia la riproduzione'],
    PlayShuffledIntent: ['riproduci {playlist} in modo casuale','riproduci {playlist} in shuffle','metti la playlist {playlist} in modo casuale','mescola {playlist}','mescola la playlist {playlist}'],
    PlayMusicIntent: ['musica','riproduci musica','voglio ascoltare musica','vorrei ascoltare musica','vorrei sentire qualcosa','musica {query}','riproduci musica {query}','musica di youtube {query}','riproduci la canzone {query}','riproduci il brano {query}','riproduci {query}','metti {query}','riproduci qualcosa di {query}','riproduci canzoni di {query}'],
    SearchPlaylistIntent: ['cerca la playlist {query}','cerca una playlist {query}','trova la playlist {query}'],
    PickIntent: ['{playlist}'],
    NewChoiceIntent: ['qualcos\'altro','qualcosa di diverso','qualcosa di nuovo','una nuova scelta','scegli qualcos\'altro'],
    ListPlaylistsIntent: ['quali playlist ci sono', 'quali playlist conosci', 'quali playlist hai', 'elenca le playlist', 'playlist', 'cosa sai fare', 'cosa posso dire', 'cosa posso fare qui'],
    PlayAudiobookIntent: ['radiodramma','un radiodramma','riproduci un radiodramma','voglio ascoltare un radiodramma','vorrei un radiodramma','radiodramma {series}','radiodramma di youtube {series}','riproduci il radiodramma {series}','voglio ascoltare il radiodramma {series}'],
    ChooseIntent: ['voglio ascoltare {query}','vorrei sentire {query}','voglio {query}','vorrei {query}','prendi {query}'],
    EpisodeIntent: ['{number}','episodio {number}','l\'episodio {number}','numero {number}','riproduci l\'episodio {number}','voglio ascoltare l\'episodio {number}','traccia {number}','risultato {number}','riproduci il numero {number}'],
    RandomEpisodeIntent: ['casuale','uno qualsiasi','un episodio qualsiasi','non importa','sorprendimi','scegli tu','un episodio casuale','episodio casuale'],
    MoreEpisodesIntent: ['altri suggerimenti','altri episodi','nuovi suggerimenti','più suggerimenti','ancora'],
    SearchIntent: ['cerca {query}','cerca su youtube {query}','cerca {query} su youtube','trova {query}','ricerca youtube {query}','riproduci da youtube {query}'],
  },
};

const META = {
  'de-DE': { summary: 'Plays your YouTube playlists.', description: 'Private playback of selected YouTube playlists via Alexa.', open: 'öffne' },
  'en-US': { summary: 'Plays your YouTube playlists.', description: 'Private playback of selected YouTube playlists via Alexa.', open: 'open' },
  'es-ES': { summary: 'Plays your YouTube playlists.', description: 'Private playback of selected YouTube playlists via Alexa.', open: 'abre' },
  'fr-FR': { summary: 'Plays your YouTube playlists.', description: 'Private playback of selected YouTube playlists via Alexa.', open: 'ouvre' },
  'it-IT': { summary: 'Plays your YouTube playlists.', description: 'Private playback of selected YouTube playlists via Alexa.', open: 'apri' },
};

const SLOTS = {
  PlayPlaylistIntent: [{ name: 'playlist', type: 'PLAYLIST_NAME' }],
  PlayShuffledIntent: [{ name: 'playlist', type: 'PLAYLIST_NAME' }],
  PlayMusicIntent: [{ name: 'query', type: 'AMAZON.SearchQuery' }],
  PlayAudiobookIntent: [{ name: 'series', type: 'AMAZON.SearchQuery' }],
  ChooseIntent: [{ name: 'query', type: 'AMAZON.SearchQuery' }],
  EpisodeIntent: [{ name: 'number', type: 'AMAZON.NUMBER' }],
  SearchIntent: [{ name: 'query', type: 'AMAZON.SearchQuery' }],
  SearchPlaylistIntent: [{ name: 'query', type: 'AMAZON.SearchQuery' }],
  PickIntent: [{ name: 'playlist', type: 'PLAYLIST_NAME' }],
};

export const LOCALES = Object.keys(SAMPLES);

/** -> { skill, models: { [locale]: model }, info } (pure, nothing is written) */
export function buildSkillPackage() {
  const pls = getPlaylists();
  const INVOCATION = pls.invocationName;
  const DISPLAY_NAME = INVOCATION.replace(/\b\w/g, (c) => c.toUpperCase());

  const playlistType = {
    name: 'PLAYLIST_NAME',
    values: Object.entries(pls.playlists).map(([key, p]) => ({
      id: key,
      name: { value: p.name, synonyms: p.synonyms },
    })),
  };

  function buildModel(samples) {
    return {
      interactionModel: {
        languageModel: {
          invocationName: INVOCATION,
          intents: [
            ...STD.map((name) => ({ name, samples: [] })),
            ...Object.entries(samples).map(([name, s]) => ({ name, ...(SLOTS[name] ? { slots: SLOTS[name] } : {}), samples: s })),
          ],
          types: [playlistType],
        },
      },
    };
  }

  const skill = {
    manifest: {
      manifestVersion: '1.0',
      publishingInformation: {
        locales: Object.fromEntries(
          Object.entries(META).map(([loc, m]) => [
            loc,
            { name: DISPLAY_NAME, summary: m.summary, description: m.description, examplePhrases: [`Alexa, ${m.open} ${INVOCATION}`] },
          ]),
        ),
        isAvailableWorldwide: false,
        distributionCountries: ['DE', 'US', 'ES', 'FR', 'IT'],
        testingInstructions: 'Private use only, not intended for publication.',
        category: 'MUSIC_AND_AUDIO',
      },
      apis: {
        custom: {
          endpoint: {
            uri: (config.baseUrl || 'https://YOUR-DOMAIN') + '/alexa',
            sslCertificateType: 'Trusted',
          },
          interfaces: [{ type: 'AUDIO_PLAYER' }],
        },
      },
    },
  };

  const models = Object.fromEntries(Object.entries(SAMPLES).map(([loc, samples]) => [loc, buildModel(samples)]));
  const info = `invocation name "${INVOCATION}", locales ${LOCALES.join(', ')}, ${Object.keys(pls.playlists).length} playlist(s), endpoint ${skill.manifest.apis.custom.endpoint.uri}`;
  return { skill, models, info };
}

/** Writes skill-package/ (ASK CLI layout) to config.skillOut. */
export function writeSkillPackage() {
  const { skill, models, info } = buildSkillPackage();
  const dir = path.join(config.skillOut, 'interactionModels/custom');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(config.skillOut, 'skill.json'), JSON.stringify(skill, null, 2) + '\n');
  for (const [loc, model] of Object.entries(models)) fs.writeFileSync(path.join(dir, `${loc}.json`), JSON.stringify(model, null, 2) + '\n');
  return info;
}
