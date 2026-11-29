# Docker installation

## Prerequisites

- Docker Engine 24+ with the Compose plugin
- A public HTTPS URL pointing to the container (see [HTTPS access](#https-access))

## Setup

```bash
git clone https://github.com/superurban/alexatube.git && cd alexatube
cp .env.example .env
```

Edit `.env`:

```ini
BASE_URL=https://alexatube.example.com   # public HTTPS URL, no trailing slash
AUDIO_SECRET=<openssl rand -hex 24>    # signs audio URLs, min. 16 characters
```

Edit `config/playlists.json` (see [CONFIGURATION.md](CONFIGURATION.md#playlists)), then start:

```bash
docker compose up -d --build
curl http://127.0.0.1:3000/healthz     # → ok
docker compose logs -f
```

The port is bound to `127.0.0.1` only. Expose it through a tunnel or reverse proxy.

### Volumes

| Host path | Container | Purpose |
|---|---|---|
| `./config` | `/app/config` (ro) | `playlists.json` — re-read on every request, no restart needed |
| `./data` | `/app/data` | Playback state |
| `./cache` | `/app/cache` | Audio cache (limited by `CACHE_MAX_MB`) |

## HTTPS access

Alexa requires a public HTTPS endpoint with a certificate from a trusted CA.

**Cloudflare Tunnel (no open ports)**

1. Cloudflare Zero Trust → Networks → Tunnels → create a tunnel, copy the token.
2. Add `TUNNEL_TOKEN=<token>` to `.env`.
3. Add a public hostname: service `http://alexatube:3000`.
4. Start with the tunnel profile:

```bash
docker compose --profile tunnel up -d
```

**Reverse proxy** — any proxy (Caddy, nginx, Traefik) forwarding your domain to `127.0.0.1:3000`. Example Caddyfile:

```
alexatube.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

## Generate the skill package

```bash
docker compose run --rm -v "$PWD/skill-package:/app/skill-package" alexatube node scripts/build-skill.js
```

Continue with [SKILL-SETUP.md](SKILL-SETUP.md).

## Update

```bash
git pull
docker compose build --no-cache    # pulls the latest yt-dlp
docker compose up -d
```

`yt-dlp` also self-updates at runtime unless `YTDLP_AUTO_UPDATE=false`.
