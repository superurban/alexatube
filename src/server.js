import express from 'express';
import { ExpressAdapter } from 'ask-sdk-express-adapter';
import { config, getPlaylists } from './config.js';
import { mountAdmin } from './admin.js';
import { skill } from './skill.js';
import { startTls } from './tls.js';
import { audioSource, getTracks, startAutoUpdate, streamJob, verifySig } from './youtube.js';

if (!config.baseUrl.startsWith('https://') && config.verifyAlexa) {
  console.error('BASE_URL must be a public https:// URL (see .env.example).');
  process.exit(1);
}
if (config.audioSecret.length < 16) {
  console.error('AUDIO_SECRET is missing or too short (min. 16 characters, see .env.example).');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');

// Alexa endpoint (verifies request signature and timestamp)
// Log every call: type/intent, HTTP status and duration (rejected requests show up here too).
app.use('/alexa', (req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => console.log(`POST /alexa → ${res.statusCode} (${Date.now() - t0} ms) ua=${req.get('user-agent') || '-'}`));
  next();
});
const adapter = new ExpressAdapter(skill, config.verifyAlexa, config.verifyAlexa);
app.post('/alexa', adapter.getRequestHandlers());
app.use((err, _req, res, next) => {
  if (!String(err?.name || err?.message).includes('AskSdk')) return next(err);
  console.warn('Alexa request rejected:', err.message);
  res.status(400).send(err.message);
});

// Audio delivery. Complete files go out via sendFile (range requests supported). While a track is still downloading,
// a request from the start is answered with the growing file, so playback begins after a few seconds.
const AUDIO_HEADERS = { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=3600' };
app.get('/audio/:file', async (req, res) => {
  const m = /^([\w-]{11})\.mp3$/.exec(req.params.file);
  if (!m || !verifySig(m[1], req.query.sig)) return res.sendStatus(403);
  try {
    const src = audioSource(m[1]);
    const range = req.headers.range;
    if (src.job && (!range || /^bytes=0-$/.test(range.trim()))) {
      await src.job.started; // fails fast if the video cannot be loaded
      res.status(200).set({ ...AUDIO_HEADERS, 'Cache-Control': 'no-store' });
      return streamJob(src.job, res);
    }
    // seeking inside an incomplete file (resume with offset) → wait for the whole file
    const file = src.file || (await src.job.promise);
    res.sendFile(file, { headers: AUDIO_HEADERS });
  } catch {
    if (!res.headersSent) res.sendStatus(502);
    else res.destroy();
  }
});

mountAdmin(app);

app.get('/healthz', (_req, res) => res.send('ok'));

app.listen(config.port, () => {
  console.log(`AlexaTube listening on port ${config.port} (${config.baseUrl || 'no BASE_URL'})`);
  startTls(app);
  startAutoUpdate();
  // Preload playlists so the first voice request is answered quickly
  for (const key of Object.keys(getPlaylists().playlists)) {
    getTracks(key).then(
      (t) => console.log(`Playlist ${key}: ${t.length} Titel`),
      (e) => console.warn(`Playlist ${key} could not be loaded:`, e.message.split('\n')[0]),
    );
  }
});
