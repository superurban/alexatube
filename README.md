# AlexaTube

A self-hosted Alexa skill that plays your YouTube playlists on Echo devices.

```
Echo ──► Alexa cloud ──► https://<your-domain>/alexa            skill logic (Node.js / Express)
                    └──► https://<your-domain>/audio/<id>.mp3   audio (fetched via yt-dlp, cached)
```

## The challenge

Alexa cannot play YouTube playlists. Voice requests like "Alexa, play …" go to the built-in music services
(Amazon Music, Spotify, …), which usually need a subscription. The only way to play other content is a custom
skill using the `AudioPlayer` interface, and that accepts nothing but a direct HTTPS audio stream (MP3/AAC) on a
publicly reachable URL. YouTube provides no such stream.

## The solution

AlexaTube is a custom skill with its own backend that bridges the gap:

1. The skill resolves the spoken playlist name to a YouTube playlist and its tracks.
2. `yt-dlp` and `ffmpeg` extract the audio and convert it to MP3, which is cached on disk.
3. The server delivers the file under an HMAC-signed HTTPS URL, which the Echo plays through `AudioPlayer`.
4. The next track is pre-fetched and queued on the Alexa side for gapless playback.

The backend needs a persistent filesystem and native binaries, so it cannot run on serverless platforms such as
Cloudflare Workers. It runs as a Docker container or a Proxmox LXC; Cloudflare Tunnel can provide the public HTTPS
endpoint without opening ports.

## Features

**Playback**

- Play playlists by name, with synonyms: *"Alexa, ask piraten sender to play Sport"*
- Ask for *music* or an *audio drama* and pick by voice; for audio dramas, 5 random episodes are suggested
  (choose by number, ask for more, or say "random")
- Search YouTube by voice: *"…play Parcels"*, *"…search for …"*, *"…search the playlist …"*; keywords such as
  *shuffled*, *playlist*, *audio drama … episode 12* work in any phrasing; *"number 3"* picks another search result
- Answers within Alexa's time limit: slow searches can be retried with *"yes"*; optional YouTube Data API key for fast searches
  (known playlists tolerate typos; the first hit is announced)
- Resume where the last playback stopped
- Next, previous, pause, resume, shuffle, repeat, stop
- Playback starts while the track is still downloading (streamed), so long audio dramas no longer time out
- Gapless playback: the next track is pre-fetched and queued on the Alexa side

**Web admin** (`/admin`, HTTPS only)

- Search YouTube playlists, filter by name or size, adopt and edit them (name, synonyms, thumbnail)
- Track count and total duration for search results and saved playlists
- **To Echo** queues a playlist or search, played on the next *"Alexa, open …"*
- Rebuilds the Alexa interaction model on save; optional automatic upload to Amazon

**Operations**

- Dynamic entities: current playlists and recent searches are recognised in open conversations without a model rebuild
- Size-limited audio cache, automatic `yt-dlp` updates
- Configurable invocation name (default `piraten sender`)
- Five locales: `de-DE`, `en-US`, `es-ES`, `fr-FR`, `it-IT`
- Request signature verification, optional skill-ID pinning, HMAC-signed audio URLs

## Requirements

| Component | Requirement |
|---|---|
| Runtime | Docker, **or** Debian 12/13 with Node.js ≥ 22.9, `ffmpeg`, `yt-dlp`, Python 3 |
| Resources | 1 vCPU, 512 MB–1 GB RAM, 12 GB disk (cache defaults to 4 GB) |
| Network | Public HTTPS URL with a valid certificate (Cloudflare Tunnel or reverse proxy) |
| Accounts | Amazon developer account (free); the skill runs in development mode on devices registered to it |

## Quick start

Choose a deployment:

| Target | Guide |
|---|---|
| Docker / Docker Compose | [docs/INSTALL-DOCKER.md](docs/INSTALL-DOCKER.md) |
| Proxmox VE (LXC, interactive helper script) | [docs/INSTALL-PROXMOX.md](docs/INSTALL-PROXMOX.md) |

Then create the Alexa skill: [docs/SKILL-SETUP.md](docs/SKILL-SETUP.md).

Minimal Docker setup:

```bash
git clone https://github.com/superurban/alexatube.git && cd alexatube
cp .env.example .env                 # set BASE_URL and AUDIO_SECRET (openssl rand -hex 24)
$EDITOR config/playlists.json        # add your playlists, or set ADMIN_PASSWORD and use the web admin
docker compose up -d --build
```

Proxmox VE (run on the host):

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/superurban/alexatube/main/deploy/proxmox-helper.sh)"
```

## Usage

| Say | Effect |
|---|---|
| "Alexa, open piraten sender" | Plays what the admin queued, otherwise resumes the last playback or asks: music or audio drama? |
| "Alexa, ask piraten sender to play Sport" | Plays the playlist *Sport* (or any of its synonyms) |
| "Alexa, ask piraten sender to play Sport shuffled" | Same, shuffled |
| "Alexa, ask piraten sender for music" | Asks what to play, then searches YouTube Music |
| "Alexa, ask piraten sender for an audio drama" | Asks for the series, then suggests 5 random episodes |
| "Alexa, ask piraten sender to search for …" | Searches YouTube and plays the result |
| "Alexa, next / previous / pause / resume / stop" | Playback control |
| "Alexa, shuffle on / loop on" | Shuffle / repeat |

The invocation name is set via `invocationName` in `config/playlists.json` or the `INVOCATION_NAME` environment
variable. After changing it, rebuild and re-import the interaction model (see [docs/SKILL-SETUP.md](docs/SKILL-SETUP.md));
the web admin does this automatically for playlist changes.

## Web admin

Set `ADMIN_PASSWORD` in `.env` and open `https://<server-ip>:3443/admin/` (self-signed certificate) or
`https://<your-domain>/admin/` through the tunnel. The admin is never served over plain HTTP. Details:
[docs/CONFIGURATION.md](docs/CONFIGURATION.md#web-admin).

## Documentation

- [Docker installation](docs/INSTALL-DOCKER.md)
- [Proxmox installation](docs/INSTALL-PROXMOX.md)
- [Alexa skill setup](docs/SKILL-SETUP.md)
- [Configuration reference](docs/CONFIGURATION.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)

## Development

```bash
npm install
npm test            # end-to-end tests against a yt-dlp stub
npm run dev         # watch mode, reads .env
npm run skill:build # generate skill-package/ from config
```

Layout: `src/` server, skill logic and web admin · `config/` playlists · `scripts/` skill-package generator ·
`deploy/` LXC installer and Proxmox helper · `test/` tests.

## Languages

`npm run skill:build` generates interaction models for `de-DE`, `en-US`, `es-ES`, `fr-FR` and `it-IT` (the same
invocation name in all of them) and a `skill.json` with English store texts. Add or remove locales in
`scripts/build-skill.js`.

Spoken responses follow the locale of each Alexa request (`src/i18n.js`, German as fallback). Audio drama episodes
are searched with the locale's word for "episode" (Folge, Episode, Episodio, Épisode).

## Legal

Downloading content from YouTube may violate YouTube's Terms of Service. This project is intended for private use
only. Access is restricted by Alexa request signature verification, optional skill-ID pinning and signed audio URLs.
