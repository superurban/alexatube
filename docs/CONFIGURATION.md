# Configuration reference

## Environment variables (`.env`)

| Variable | Default | Description |
|---|---|---|
| `BASE_URL` | — | **Required.** Public HTTPS URL, no trailing slash |
| `AUDIO_SECRET` | — | **Required.** HMAC secret for audio URLs, ≥ 16 chars (`openssl rand -hex 24`) |
| `SKILL_ID` | — | Alexa skill ID; when set, other skills are rejected |
| `ASK_CLIENT_ID` / `ASK_CLIENT_SECRET` / `ASK_REFRESH_TOKEN` | — | Optional. With `SKILL_ID`, the admin uploads the interaction model to Amazon automatically on every save (see [SKILL-SETUP.md](SKILL-SETUP.md#automatic-model-upload)) |
| `PORT` | `3000` | HTTP listen port |
| `INVOCATION_NAME` | — | Overrides `invocationName` from `playlists.json` |
| `CACHE_MAX_MB` | `4000` | Maximum audio cache size |
| `AUDIO_BITRATE` | `160K` | MP3 bitrate |
| `CACHE_DIR` / `DATA_DIR` | `cache` / `data` | Storage locations |
| `PLAYLISTS_FILE` | `config/playlists.json` | Playlist file path |
| `YOUTUBE_API_KEY` | — | Optional, recommended. YouTube Data API v3 key for voice searches (~0.3 s instead of 2–5 s via yt-dlp; Alexa allows 8 s per answer). Free quota: 10,000 units/day, a search costs ~100. yt-dlp is used without a key and when the API fails |
| `YTDLP_BIN` | `yt-dlp` | yt-dlp binary |
| `FFMPEG_BIN` | `ffmpeg` | ffmpeg binary (converts the audio to MP3 while it downloads) |
| `YTDLP_ARGS` | `--js-runtimes node` | Extra yt-dlp arguments |
| `YTDLP_COOKIES` | — | Path to a Netscape `cookies.txt` (private/age-restricted playlists, bot checks) |
| `YTDLP_AUTO_UPDATE` | `true` | Self-update yt-dlp periodically |
| `TLS_PORT` | `3443` | HTTPS port for the web admin; `0` disables it. Own certificate: `TLS_CERT` + `TLS_KEY`, otherwise a self-signed one is created in `data/tls/` |
| `ADMIN_PASSWORD` | — | Enables the web admin at `/admin`; without it the admin returns 404 |
| `ALEXA_VERIFY` | `true` | Request signature verification. Set `false` for local testing only |
| `TUNNEL_TOKEN` | — | Cloudflare Tunnel token (Docker `tunnel` profile) |

Changes require a restart.

## Playlists

`config/playlists.json` is re-read on every request; no restart needed.

```json
{
  "invocationName": "piraten sender",
  "default": "sport",
  "playlists": {
    "sport": {
      "name": "Sport",
      "synonyms": ["workout", "training"],
      "url": "https://www.youtube.com/playlist?list=PLxxxxxxxx"
    }
  }
}
```

| Key | Description |
|---|---|
| `invocationName` | Skill invocation name; default `piraten sender`. `INVOCATION_NAME` takes precedence |
| `default` | Playlist key played on "open piraten sender"; falls back to the first entry |
| `playlists.<key>.name` | Spoken name |
| `playlists.<key>.synonyms` | Alternative spoken names |
| `playlists.<key>.url` | YouTube playlist URL (required) |

After editing names, synonyms or the invocation name, run `npm run skill:build` and re-import the model
([SKILL-SETUP.md](SKILL-SETUP.md)). Alexa only recognises names present in the model.

## Voice requests

Free text from any intent goes through one keyword parser ([src/query.js](../src/query.js)), so it does not matter
which of the similar sample phrases Alexa matched:

| Said | Result |
|---|---|
| *spiele Queen* / *ich möchte bitte Queen hören* | YouTube search, first hit is announced |
| *spiele Sport gemischt* | own playlist (name, synonym or small typo), shuffled |
| *spiele die Playlist Lofi* | own playlist if known, otherwise a YouTube playlist search |
| *Hörspiel Die drei Fragezeichen* | episode suggestions |
| *Hörspiel Die drei Fragezeichen Folge 125* / *Die drei Fragezeichen Folge hundertfünfundzwanzig* | plays that episode directly |
| *Nummer 3* / *Titel 3* (while something plays) | result or track 3 of the current queue, episode 3 of the current audio drama |
| *Musik* / *Hörspiel* | continues the last music / audio drama |

Every answer is sent within ~6.5 s. If a search takes longer, Alexa says so and asks whether to try again; the search
keeps running, and *"ja"* then plays the result.

## Web admin

Set `ADMIN_PASSWORD` and open `https://<server-ip>:3443/admin/` (self-signed certificate: accept the browser warning once) or `https://<your-domain>/admin/` through the tunnel. The admin is never served over plain HTTP; port 3000 redirects to the HTTPS port. Search YouTube playlists (filter by name or size),
paste a playlist link, adopt title and thumbnail, edit spoken names and synonyms, set the default playlist.
Every change is written to `config/playlists.json` immediately. The file must be writable (in Docker the
`config` volume is mounted read-write; the container user is `node`, uid 1000).

After changing names, synonyms or the invocation name, the UI reminds you to run `npm run skill:build`.
Use a long password: the admin is reachable wherever the skill is, and failed logins are rate-limited per IP.

## Cookies

For private or age-restricted playlists, or "confirm you're not a bot" errors, export a `cookies.txt` from a
logged-in browser, place it in `data/` and set `YTDLP_COOKIES=/app/data/cookies.txt` (Docker) or
`/opt/alexatube/data/cookies.txt` (LXC).

## HTTP endpoints

| Endpoint | Description |
|---|---|
| `POST /alexa` | Alexa skill endpoint (signature-verified) |
| `GET /audio/<id>.mp3?sig=…` | Signed audio stream. Cached files support range requests; a track still downloading is streamed as it grows |
| `GET /healthz` | Health check |
