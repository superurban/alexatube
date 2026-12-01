#!/usr/bin/env bash
# Installs AlexaTube natively (no Docker) in a Debian 12/13 container or VM.
# Run as root from the project folder:
#   deploy/install-lxc.sh [--tunnel <CLOUDFLARE_TUNNEL_TOKEN>] [--answers <datei>]
# --answers: file with KEY=VALUE lines merged into .env (used by the Proxmox helper).
set -euo pipefail

APP=/opt/alexatube
SRC="$(cd "$(dirname "$0")/.." && pwd)"
TUNNEL_TOKEN=""
ANSWERS=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --tunnel) TUNNEL_TOKEN="${2:?Token missing}"; shift 2 ;;
    --answers) ANSWERS="${2:?File missing}"; shift 2 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done
[[ $EUID -eq 0 ]] || { echo "Please run as root"; exit 1; }

export DEBIAN_FRONTEND=noninteractive
# Fresh containers have no locales generated; C.UTF-8 always exists (silences perl/apt warnings)
export LANG=C.UTF-8 LC_ALL=C.UTF-8
unset LANGUAGE
apt-get update -qq
apt-get -y -qq -o Dpkg::Options::=--force-confold upgrade >/dev/null
apt-get install -y -qq curl ca-certificates ffmpeg python3 rsync openssl xz-utils >/dev/null

# Node >= 22.9 (Debian only ships Node 20). Try NodeSource, fall back to the official nodejs.org build.
node_ok() {
  command -v node >/dev/null &&
    node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=9)?0:1)'
}
remove_nodesource() { # undo a half-finished NodeSource setup so later "apt-get update" runs stay clean
  rm -f /etc/apt/sources.list.d/nodesource.* /etc/apt/keyrings/nodesource.gpg /usr/share/keyrings/nodesource.gpg
  apt-get purge -y -qq nodejs >/dev/null 2>&1 || true   # Debian's Node 20, if it slipped in
  apt-get update -qq || true
}
install_node_nodesource() {
  local i
  rm -f /tmp/nodesource_setup.sh
  for i in 1 2 3; do
    curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh && break
    echo "deb.nodesource.com not reachable (attempt $i/3) …" >&2; sleep 5
  done
  [[ -s /tmp/nodesource_setup.sh ]] || return 1
  bash /tmp/nodesource_setup.sh >/dev/null || return 1
  apt-get install -y -qq nodejs >/dev/null || return 1
  hash -r
  node_ok   # setup can "succeed" without the repo (key download failed) and leave Debian's Node 20
}
install_node_tarball() {
  local arch base file
  case "$(dpkg --print-architecture)" in
    amd64) arch=x64 ;; arm64) arch=arm64 ;; *) echo "Unsupported architecture" >&2; return 1 ;;
  esac
  base=https://nodejs.org/dist/latest-v22.x
  curl -fsSL --retry 3 "$base/SHASUMS256.txt" -o /tmp/node-SHASUMS256.txt || return 1
  file="$(awk -v a="linux-$arch.tar.xz" '$2 ~ a"$" {print $2}' /tmp/node-SHASUMS256.txt)"
  [[ -n "$file" ]] || return 1
  curl -fsSL --retry 3 "$base/$file" -o "/tmp/$file" || return 1
  (cd /tmp && grep " $file\$" node-SHASUMS256.txt | sha256sum -c - >/dev/null) || { echo "Node checksum mismatch" >&2; return 1; }
  tar -xJf "/tmp/$file" -C /usr/local --strip-components=1 --exclude CHANGELOG.md --exclude README.md --exclude LICENSE
  rm -f "/tmp/$file"
}
if ! node_ok; then
  if ! install_node_nodesource; then
    echo "NodeSource did not provide Node >= 22.9, using the nodejs.org build instead …" >&2
    remove_nodesource
    install_node_tarball ||
      { echo "Could not install Node.js: check the container's DNS (can it resolve deb.nodesource.com / nodejs.org?)" >&2; exit 1; }
    hash -r
  fi
  node_ok || { echo "Node.js >= 22.9 required, found $(node -v 2>/dev/null || echo none)" >&2; exit 1; }
fi
NODE_BIN="$(command -v node)"

# Service user + yt-dlp (user may self-update via "yt-dlp -U")
id alexatube &>/dev/null || useradd -r -m -d /var/lib/alexatube -s /usr/sbin/nologin alexatube
curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
chmod 755 /usr/local/bin/yt-dlp
chown alexatube /usr/local/bin/yt-dlp

# Copy application (existing .env, playlists, cache and data are preserved)
mkdir -p "$APP"
rsync -a --delete \
  --exclude node_modules --exclude .env --exclude cache --exclude data --exclude config/playlists.json \
  "$SRC"/ "$APP"/
# rsync -a copies the source dir's mode (mktemp -d = 0700) onto $APP; the service user must be able to enter it
chmod 755 "$APP"
[[ -f "$APP/config/playlists.json" ]] || cp "$SRC/config/playlists.json" "$APP/config/playlists.json"
if [[ ! -f "$APP/.env" ]]; then
  cp "$SRC/.env.example" "$APP/.env"
  sed -i "s|^AUDIO_SECRET=.*|AUDIO_SECRET=$(openssl rand -hex 24)|" "$APP/.env"
  NEW_ENV=1
fi
# Merge answers from the helper into .env (replaces existing keys, avoids sed escaping issues)
if [[ -n "$ANSWERS" && -f "$ANSWERS" ]]; then
  while IFS= read -r line; do
    [[ "$line" =~ ^[A-Z_]+= ]] || continue
    key="${line%%=*}"
    { grep -v "^#\? *${key}=" "$APP/.env" || true; echo "$line"; } >"$APP/.env.tmp" && mv "$APP/.env.tmp" "$APP/.env"
  done <"$ANSWERS"
  rm -f "$ANSWERS"
fi
(cd "$APP" && npm install --omit=dev --silent)
mkdir -p "$APP/cache" "$APP/data"
chown -R alexatube:alexatube "$APP/cache" "$APP/data"
# The web admin (/admin) rewrites playlists.json: the service user needs write access to the file and its folder
chown alexatube:alexatube "$APP/config" "$APP/config/playlists.json"
chown -R alexatube:alexatube "$APP/skill-package"   # the admin rebuilds the Alexa model here
chmod 640 "$APP/.env"; chgrp alexatube "$APP/.env"
# Interaction model for the current playlists, invocation name and BASE_URL (ready to paste into the console)
(cd "$APP" && runuser -u alexatube -- env HOME=/var/lib/alexatube "$NODE_BIN" --env-file-if-exists=.env scripts/build-skill.js >/dev/null) ||
  echo "Note: could not build the skill model (cd $APP && npm run skill:build)" >&2

cat >/etc/systemd/system/alexatube.service <<EOF
[Unit]
Description=AlexaTube
After=network-online.target
Wants=network-online.target

[Service]
User=alexatube
WorkingDirectory=$APP
EnvironmentFile=$APP/.env
Environment=HOME=/var/lib/alexatube
ExecStart=$NODE_BIN src/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable alexatube >/dev/null

if [[ -n "$TUNNEL_TOKEN" ]]; then
  curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$(dpkg --print-architecture).deb" -o /tmp/cloudflared.deb
  dpkg -i /tmp/cloudflared.deb >/dev/null
  # Re-running with a new token replaces the old connector (otherwise "service install" refuses)
  if systemctl list-unit-files cloudflared.service &>/dev/null && [[ -f /etc/systemd/system/cloudflared.service ]]; then
    cloudflared service uninstall >/dev/null 2>&1 || true
  fi
  cloudflared service install "$TUNNEL_TOKEN"
  echo "Cloudflare Tunnel installed (route: public hostname → http://localhost:3000)"
fi

if [[ "${NEW_ENV:-}" == 1 ]]; then
  echo
  echo "Installed but not started yet. Now adjust:"
  echo "  nano $APP/.env                    (check/set BASE_URL)"
  echo "  nano $APP/config/playlists.json   (your playlists)"
  echo "  systemctl start alexatube && journalctl -u alexatube -f"
else
  systemctl restart alexatube
  echo "Updated and restarted."
  grep -q '^ADMIN_PASSWORD=.' "$APP/.env" || echo "Web admin is off. To enable: echo 'ADMIN_PASSWORD=<long password>' >> $APP/.env && systemctl restart alexatube  → open <BASE_URL>/admin/"
fi
