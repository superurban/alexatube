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
| `YTDLP_BIN` | `yt-dlp` | yt-dlp binary |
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
| `GET /audio/<id>.mp3?sig=…` | Signed audio stream with range support |
| `GET /healthz` | Health check |
