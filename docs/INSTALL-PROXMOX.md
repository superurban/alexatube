# Proxmox VE installation

The helper script creates an unprivileged Debian LXC container and installs AlexaTube natively (systemd, no
Docker). It follows the conventions of the community Proxmox VE Helper-Scripts: default or advanced settings,
step-by-step status output with a log file under `/tmp`, network and DNS checks before installing, an offer to
remove the container if setup fails, and an `update` command inside the container.

## Requirements

- Proxmox VE 8 or 9, run as `root` on the host
- Internet access from the host and the container
- A public HTTPS URL for the service (see [HTTPS](#https))

Default container: unprivileged with nesting, 1 vCPU, 1 GB RAM, 512 MB swap, 12 GB disk, DHCP, the host's DNS
servers and timezone, console auto-login as root.

## Run the helper

On the Proxmox host, as `root`:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/superurban/alexatube/main/deploy/proxmox-helper.sh)"
```

Alternatively, copy the project folder to the host and run `deploy/proxmox-helper.sh` (also the way to go for a
private fork).

### Prompts

First choose **Defaults** or **Advanced**. Advanced asks for the container settings below; Defaults uses the
values in the table. The summary at the end offers **Change** to switch to advanced settings.

| Setting | Default | Notes |
|---|---|---|
| Container ID | next free | Advanced only |
| Hostname | `alexatube` | Advanced only |
| Root password | none | Advanced only; empty = automatic root login on the console |
| CPU cores / RAM / disk | 1 / 1024 MB / 12 GB | Advanced only; disk includes the audio cache |
| Bridge | `vmbr0` | Advanced only |
| Network | DHCP | Advanced only; static IP/CIDR (no mask = `/24`) and gateway |
| DNS server(s) | host's nameservers | Advanced only; space-separated |
| Cache size | 4000 MB | Advanced only; `CACHE_MAX_MB` |
| Invocation name | `piraten sender` | Lowercase letters and spaces |
| Public HTTPS URL | — | Becomes `BASE_URL` |
| First playlist (name, URL) | — | Optional; edit `playlists.json` later |
| Cloudflare Tunnel token | — | Optional; installs `cloudflared` in the container |
| Skill ID | — | Optional; add after creating the skill |
| Storage (rootfs, templates) | selection list | Skipped if only one exists |

The script then downloads the Debian template, creates and starts the container, installs Node.js 22, ffmpeg
and yt-dlp, generates `AUDIO_SECRET`, writes `.env`, starts the `alexatube` service and checks `/healthz`.

Before installing, it checks that the container gets an IPv4 address and can resolve `deb.debian.org`,
`deb.nodesource.com`, `nodejs.org` and `github.com`. If that fails it prints the container's address, route and
`resolv.conf` and tells you whether the gateway or the DNS server is the problem.

## Operation

Without a root password, the container console in the Proxmox web UI logs in as root automatically. To use SSH,
set a password first with `pct exec <CTID> -- passwd`.

```bash
pct enter <CTID>
systemctl status alexatube
journalctl -u alexatube -f
nano /opt/alexatube/.env                  # restart after changes: systemctl restart alexatube
nano /opt/alexatube/config/playlists.json # no restart needed
```

| Path (in container) | Content |
|---|---|
| `/opt/alexatube` | Application |
| `/opt/alexatube/.env` | Configuration (mode 640) |
| `/opt/alexatube/cache`, `/opt/alexatube/data` | Cache, state |

## Update

Inside the container (console or `pct enter <CTID>`), run `update`. Alternatively re-run the helper on the host
with `--update` and select the container. Code, `yt-dlp` and Debian packages are refreshed; `.env`, playlists and
cache are preserved.

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/superurban/alexatube/main/deploy/proxmox-helper.sh)" -- --update
```

## HTTPS

Port 3000 serves plain HTTP; HTTPS is terminated by Cloudflare or your reverse proxy.

- **Cloudflare Tunnel, automatic (recommended):** choose *automatic* in the helper and enter a Cloudflare API
  token (dash.cloudflare.com → My Profile → API Tokens → Custom) with **Account › Cloudflare Tunnel › Edit** and
  **Zone › DNS › Edit**. The helper creates (or reuses) the tunnel `alexatube-<host>`, routes the host to
  `http://localhost:3000`, points the DNS record at the tunnel (an existing A/AAAA/CNAME for that name is
  replaced) and installs `cloudflared` in the container. The token is not stored.
- **Cloudflare Tunnel with an existing token:** add a public hostname to *that* tunnel pointing to
  `http://localhost:3000`. If the domain still points at another tunnel without a running connector,
  Cloudflare answers with error 1033.
- **Reverse proxy:** forward your domain to `http://<container-ip>:3000`.

To set up or repair the tunnel of an existing container (e.g. after error 1033), run the helper with `--tunnel`:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/superurban/alexatube/main/deploy/proxmox-helper.sh)" -- --tunnel
```

The helper checks `https://<your-domain>/healthz` at the end and only lists the steps still open.

## Skill package

```bash
pct exec <CTID> -- bash -c 'cd /opt/alexatube && npm run skill:build'
pct pull <CTID> /opt/alexatube/skill-package/interactionModels/custom/de-DE.json ./de-DE.json
```

Continue with [SKILL-SETUP.md](SKILL-SETUP.md).

## Installing without the helper

On an existing Debian 12/13 container or VM, as root from the project folder:

```bash
deploy/install-lxc.sh [--tunnel <CLOUDFLARE_TUNNEL_TOKEN>]
```

Re-running updates the code and `yt-dlp` and keeps `.env`, playlists and cache.
