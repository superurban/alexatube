#!/usr/bin/env bash
# AlexaTube – Proxmox VE helper script, following the conventions of the community
# Proxmox VE Helper-Scripts: default/advanced settings, unprivileged LXC with nesting, console auto-login,
# step-by-step status output with a log file, network/DNS checks, cleanup offer on failure,
# and an "update" command inside the container.
#
# Run as root on the PROXMOX HOST:
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/superurban/alexatube/main/deploy/proxmox-helper.sh)"
# or from a checked-out / copied project folder:  deploy/proxmox-helper.sh
#
# Options:  --update   update an existing container (code + yt-dlp); .env, playlists and cache are kept
#           --tunnel   set up / repair the Cloudflare Tunnel of an existing container (API token; route + DNS)
# Env:      REPO, BRANCH (default superurban/alexatube, main); GH_TOKEN only needed if the repo is private
set -Eeuo pipefail

REPO="${REPO:-superurban/alexatube}"
BRANCH="${BRANCH:-main}"
APP="AlexaTube"
TITLE="$APP LXC"
LOG="/tmp/alexatube-helper-$(date +%Y%m%d-%H%M%S).log"
CTID=""
CT_CREATED=0
: >"$LOG"

# ---------- output ----------
if [[ -t 1 ]]; then
  YW=$'\033[33m' GN=$'\033[1;92m' RD=$'\033[01;31m' BL=$'\033[36m' BD=$'\033[1m' CL=$'\033[m' CLR=$'\r\033[K'
else
  YW="" GN="" RD="" BL="" BD="" CL="" CLR=""
fi
msg_info()  { printf ' %s◌%s %s…' "$YW" "$CL" "$1"; echo "### $1" >>"$LOG"; }
msg_ok()    { printf '%s %s✔%s %s\n' "$CLR" "$GN" "$CL" "$1"; }
msg_warn()  { printf '%s %s!%s %s\n' "$CLR" "$YW" "$CL" "$1"; }
msg_error() { printf '%s %s✖%s %s\n' "$CLR" "$RD" "$CL" "$1" >&2; }
run()       { "$@" >>"$LOG" 2>&1; }   # run a command, output only into the log

header() {
  clear
  printf '\n %s%s%s  ·  Alexa skill for YouTube playlists\n %sgithub.com/%s%s\n\n' "$BL$BD" "$APP" "$CL" "$BL" "$REPO" "$CL"
}

show_log_tail() {
  [[ -s "$LOG" ]] || return 0
  echo "${YW}--- last lines of $LOG ---${CL}" >&2
  tail -n 25 "$LOG" >&2
  echo "${YW}--- full log: $LOG ---${CL}" >&2
}
offer_destroy() {
  (( CT_CREATED )) || return 0
  CT_CREATED=0
  if whiptail --title "$TITLE" --defaultno --yesno "Setup did not finish.\n\nRemove container $CTID again?\n(No = keep it for inspection: pct enter $CTID)" 11 64; then
    run pct stop "$CTID" || true
    if run pct destroy "$CTID" --purge; then msg_ok "Removed container $CTID"; else msg_error "Could not remove container $CTID"; fi
  else
    msg_warn "Container $CTID kept: pct enter $CTID"
  fi
}
die() { msg_error "$*"; show_log_tail; offer_destroy; exit 1; }
on_error() {
  local rc=$? line=$1
  trap - ERR
  if [[ $rc -eq 130 ]]; then echo; msg_warn "Aborted."; offer_destroy; exit 130; fi
  msg_error "Failed at line $line (exit $rc)"
  show_log_tail; offer_destroy; exit "$rc"
}
trap 'on_error $LINENO' ERR
trap 'rm -rf "${STAGE:-}" /tmp/alexatube-src.tgz /tmp/alexatube.tgz' EXIT

# ---------- dialogs ----------
ask() { # ask "question" "default" -> stdout; cancel aborts
  whiptail --title "$TITLE" --inputbox "$1" 10 72 "$2" 3>&1 1>&2 2>&3 || exit 130
}
ask_int() { # ask_int "question" "default"
  local v
  while :; do
    v=$(ask "$1" "$2")
    [[ "$v" =~ ^[1-9][0-9]*$ ]] && { echo "$v"; return; }
    whiptail --title "$TITLE" --msgbox "Please enter a positive whole number." 8 50 >&2
  done
}
ask_secret() { whiptail --title "$TITLE" --passwordbox "$1" 10 72 "" 3>&1 1>&2 2>&3 || exit 130; }
pick_storage() { # pick_storage "title" content -> storage (no dialog if there is only one)
  local content="$2" items=() name status avail
  while read -r name _ status _ _ avail _; do
    [[ "$status" == active ]] || continue
    items+=("$name" "$(numfmt --to=iec --from-unit=1024 "$avail" 2>/dev/null || echo "$avail KiB") free")
  done < <(pvesm status -content "$content" | tail -n +2)
  [[ ${#items[@]} -gt 0 ]] || { echo "No active storage with content type '$content' found." >&2; exit 1; }
  if [[ ${#items[@]} -eq 2 ]]; then echo "${items[0]}"; return; fi
  whiptail --title "$TITLE" --menu "$1" 16 64 6 "${items[@]}" 3>&1 1>&2 2>&3 || exit 130
}

OCTET='(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])'
IPV4="$OCTET\.$OCTET\.$OCTET\.$OCTET"

# ---------- source ----------
fetch_source() { # puts the source tree into $STAGE
  STAGE="$(mktemp -d)"
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." 2>/dev/null && pwd || true)"
  if [[ -n "$here" && -f "$here/package.json" && -f "$here/src/server.js" ]]; then
    msg_info "Copying source from $here"
    tar -C "$here" --exclude=node_modules --exclude=.env --exclude=cache --exclude=data --exclude=.git -cf - . | tar -C "$STAGE" -xf -
    msg_ok "Source: local folder $here"
  else
    msg_info "Downloading source from github.com/$REPO ($BRANCH)"
    local auth=()
    if [[ -n "${GH_TOKEN:-}" ]]; then auth=(-H "Authorization: Bearer $GH_TOKEN"); fi
    run curl -fsSL "${auth[@]}" "https://api.github.com/repos/$REPO/tarball/$BRANCH" -o /tmp/alexatube-src.tgz ||
      die "Download failed (check REPO/BRANCH; set GH_TOKEN if the repository is private)."
    tar -xzf /tmp/alexatube-src.tgz -C "$STAGE" --strip-components=1
    msg_ok "Source: github.com/$REPO ($BRANCH)"
  fi
}
push_source() { # push_source CTID
  tar -C "$STAGE" -czf /tmp/alexatube.tgz .
  run pct push "$1" /tmp/alexatube.tgz /root/alexatube.tgz
  rm -f /tmp/alexatube.tgz
  run pct exec "$1" -- bash -c 'rm -rf /root/alexatube && mkdir -p /root/alexatube && tar -xzf /root/alexatube.tgz -C /root/alexatube && rm /root/alexatube.tgz'
}

# ---------- Cloudflare ----------
# Cloudflare Tunnel via API: tunnel "alexatube-<host>" (created or reused), route <host> → http://localhost:3000,
# proxied DNS CNAME <host> → <tunnel>.cfargotunnel.com (replaces any other A/AAAA/CNAME for that name).
# Prints the connector token. The API token is passed via the environment, never on the command line.
cf_tunnel_setup() {
  CF_API_TOKEN="$CF_API" CF_HOST="$PUBLIC_HOST" python3 - <<'PY'
import json, os, sys, urllib.request, urllib.error
API = "https://api.cloudflare.com/client/v4"
tok, host = os.environ["CF_API_TOKEN"].strip(), os.environ["CF_HOST"].lower()
def cf(method, path, body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r: d = json.load(r)
    except urllib.error.HTTPError as e:
        try: d = json.load(e)
        except Exception: sys.exit(f"Cloudflare API {method} {path.split('?')[0]}: HTTP {e.code}")
    if not d.get("success"):
        msg = "; ".join(x.get("message", "") for x in d.get("errors", [])) or "unknown error"
        sys.exit(f"Cloudflare API {method} {path.split('?')[0]}: {msg}")
    return d["result"]
labels, zone = host.split("."), None
for i in range(len(labels) - 1):
    r = cf("GET", "/zones?name=" + ".".join(labels[i:]))
    if r: zone = r[0]; break
if not zone: sys.exit(f"No Cloudflare zone for {host} found with this token (needs Zone › DNS › Edit for that zone).")
acc, zid = zone["account"]["id"], zone["id"]
name = "alexatube-" + host
found = cf("GET", f"/accounts/{acc}/cfd_tunnel?is_deleted=false&name={name}")
tid = found[0]["id"] if found else cf("POST", f"/accounts/{acc}/cfd_tunnel", {"name": name, "config_src": "cloudflare"})["id"]
cf("PUT", f"/accounts/{acc}/cfd_tunnel/{tid}/configurations",
   {"config": {"ingress": [{"hostname": host, "service": "http://localhost:3000"}, {"service": "http_status:404"}]}})
target = f"{tid}.cfargotunnel.com"
keep = False
for rec in cf("GET", f"/zones/{zid}/dns_records?name={host}"):
    if rec["type"] == "CNAME" and rec["content"] == target:
        if not rec.get("proxied"): cf("PATCH", f"/zones/{zid}/dns_records/{rec['id']}", {"proxied": True})
        keep = True
    elif rec["type"] in ("A", "AAAA", "CNAME"):
        cf("DELETE", f"/zones/{zid}/dns_records/{rec['id']}")
if not keep:
    cf("POST", f"/zones/{zid}/dns_records", {"type": "CNAME", "name": host, "content": target, "proxied": True, "comment": "AlexaTube tunnel"})
print(cf("GET", f"/accounts/{acc}/cfd_tunnel/{tid}/token"))
PY
}
install_tunnel() { # install_tunnel CTID TOKEN: cloudflared as a service in the container (replaces an older connector)
  run pct exec "$1" -- bash -c 'set -e
    if ! command -v cloudflared >/dev/null; then
      curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$(dpkg --print-architecture).deb" -o /tmp/cloudflared.deb
      dpkg -i /tmp/cloudflared.deb; rm -f /tmp/cloudflared.deb
    fi
    [[ -f /etc/systemd/system/cloudflared.service ]] && cloudflared service uninstall || true
    cloudflared service install "$(cat)"' <<<"$2"
}

# ---------- preflight ----------
header
[[ $EUID -eq 0 ]] || die "Please run as root on the Proxmox host."
for c in pct pveam pvesh pvesm pveversion whiptail python3 curl tar numfmt; do
  command -v "$c" >/dev/null || die "'$c' not found – this script belongs on a Proxmox VE host."
done
pveversion | grep -Eq 'pve-manager/([89]|[1-9][0-9])\.' || die "Proxmox VE 8 or newer required (found: $(pveversion))."
HOST_ARCH="$(dpkg --print-architecture)"
case "$HOST_ARCH" in amd64|arm64) ;; *) die "Unsupported host architecture: $HOST_ARCH" ;; esac

# ---------- tunnel mode: (re)connect an existing container to Cloudflare ----------
if [[ "${1:-}" == "--tunnel" ]]; then
  items=()
  while read -r id name; do
    if pct exec "$id" -- test -d /opt/alexatube </dev/null 2>/dev/null; then items+=("$id" "$name"); fi
  done < <(pct list | awk 'NR>1 && $2=="running" {print $1, $NF}')
  [[ ${#items[@]} -gt 0 ]] || die "No running $APP container found."
  CTID=$(whiptail --title "$TITLE" --menu "Which container should get the Cloudflare Tunnel?" 16 60 6 "${items[@]}" 3>&1 1>&2 2>&3) || exit 130
  BASE_URL="$(pct exec "$CTID" -- sed -n 's/^BASE_URL=//p' /opt/alexatube/.env | tail -n1)"
  PUBLIC_HOST="${BASE_URL#https://}"; PUBLIC_HOST="${PUBLIC_HOST%%/*}"
  [[ -n "$PUBLIC_HOST" && "$BASE_URL" == https://* ]] || die "BASE_URL in /opt/alexatube/.env of container $CTID is not an https:// URL."
  CF_API=$(ask_secret "Cloudflare API token for $PUBLIC_HOST with the permissions\n  Account › Cloudflare Tunnel › Edit\n  Zone › DNS › Edit")
  msg_info "Setting up Cloudflare Tunnel for $PUBLIC_HOST"
  CF_ERR="$(mktemp)"
  TUNNEL="$(cf_tunnel_setup 2>"$CF_ERR")" || { cat "$CF_ERR" >>"$LOG"; die "Cloudflare: $(tail -n1 "$CF_ERR")"; }
  rm -f "$CF_ERR"
  msg_ok "Cloudflare Tunnel alexatube-$PUBLIC_HOST → http://localhost:3000, DNS $PUBLIC_HOST"
  msg_info "Connecting container $CTID"
  install_tunnel "$CTID" "$TUNNEL" || die "Could not install cloudflared in container $CTID."
  msg_ok "Container $CTID connected"
  msg_info "Checking $BASE_URL/healthz"
  for _ in $(seq 1 20); do
    if [[ "$(curl -fsS --max-time 5 "$BASE_URL/healthz" 2>/dev/null)" == ok* ]]; then msg_ok "Reachable at $BASE_URL"; exit 0; fi
    sleep 3
  done
  msg_warn "$BASE_URL/healthz does not answer yet – check: pct exec $CTID -- journalctl -u cloudflared -n 50"
  exit 1
fi

# ---------- update mode ----------
if [[ "${1:-}" == "--update" ]]; then
  items=()
  while read -r id name; do
    if pct exec "$id" -- test -d /opt/alexatube </dev/null 2>/dev/null; then items+=("$id" "$name"); fi
  done < <(pct list | awk 'NR>1 && $2=="running" {print $1, $NF}')
  [[ ${#items[@]} -gt 0 ]] || die "No running $APP container found."
  CTID=$(whiptail --title "$TITLE" --menu "Which container should be updated?" 16 60 6 "${items[@]}" 3>&1 1>&2 2>&3) || exit 130
  fetch_source
  msg_info "Updating container $CTID (code, yt-dlp, packages)"
  push_source "$CTID"
  run pct exec "$CTID" -- /root/alexatube/deploy/install-lxc.sh
  msg_ok "Container $CTID updated"
  exit 0
fi

# ---------- settings ----------
HOST_DNS="$(awk '$1=="nameserver" && $2 ~ /^[0-9.]+$/ && $2 !~ /^127\./ {printf "%s ", $2}' /etc/resolv.conf 2>/dev/null | sed 's/ $//')"
default_settings() {
  CTID="$(pvesh get /cluster/nextid)"
  HN=alexatube; PW=""; CORES=1; RAM=1024; DISK=12; BRIDGE=vmbr0
  NET="ip=dhcp"; GW=""; DNS="${HOST_DNS:-1.1.1.1 9.9.9.9}"; CACHE_MB=4000
}
advanced_settings() {
  local v pw2 ip cur
  while :; do
    v=$(ask_int "Container ID" "$CTID")
    if pct status "$v" &>/dev/null || qm status "$v" &>/dev/null; then
      whiptail --title "$TITLE" --msgbox "ID $v is already in use." 8 40; continue
    fi
    CTID=$v; break
  done
  HN=$(ask "Hostname" "$HN")
  while :; do
    PW=$(ask_secret "Root password for the container\n(leave empty = no password, automatic root login on the console)")
    [[ -z "$PW" ]] && break
    if [[ ${#PW} -lt 5 ]]; then whiptail --title "$TITLE" --msgbox "At least 5 characters." 8 40; continue; fi
    pw2=$(ask_secret "Repeat the root password")
    [[ "$PW" == "$pw2" ]] && break
    whiptail --title "$TITLE" --msgbox "Passwords do not match." 8 40
  done
  CORES=$(ask_int "CPU cores" "$CORES")
  RAM=$(ask_int "RAM in MB" "$RAM")
  DISK=$(ask_int "Disk size in GB (includes the audio cache)" "$DISK")
  BRIDGE=$(ask "Network bridge" "$BRIDGE")
  if whiptail --title "$TITLE" --yesno "Configure the network via DHCP?\n(No = static IP)" 10 60; then
    NET="ip=dhcp"; GW=""
  else
    cur="${NET#ip=}"; cur="${cur%%,*}"; [[ "$cur" == dhcp ]] && cur=""
    while :; do
      ip=$(ask "IPv4 address with netmask, e.g. 192.168.1.50/24" "$cur")
      ip="${ip//[[:space:]]/}"; cur="$ip"
      [[ "$ip" =~ ^$IPV4$ ]] && ip="$ip/24"
      [[ "$ip" =~ ^$IPV4/([0-9]|[12][0-9]|3[0-2])$ ]] && break
      whiptail --title "$TITLE" --msgbox "Invalid address, expected e.g. 192.168.1.50/24" 8 56
    done
    while :; do
      GW=$(ask "Gateway" "${GW:-${ip%.*}.1}")
      GW="${GW//[[:space:]]/}"
      [[ "$GW" =~ ^$IPV4$ ]] && break
      whiptail --title "$TITLE" --msgbox "Invalid gateway, expected e.g. 192.168.1.1" 8 56
    done
    NET="ip=$ip,gw=$GW"
  fi
  while :; do
    DNS=$(ask "DNS server(s), separated by spaces" "$DNS")
    DNS="$(echo "$DNS" | tr ',' ' ' | xargs)"
    local ok=1 ns
    [[ -n "$DNS" ]] || ok=0
    for ns in $DNS; do [[ "$ns" =~ ^$IPV4$ ]] || ok=0; done
    (( ok )) && break
    whiptail --title "$TITLE" --msgbox "Enter one or more IPv4 addresses, e.g. 192.168.1.1 1.1.1.1" 8 64
  done
  CACHE_MB=$(ask_int "Maximum audio cache size in MB" "$CACHE_MB")
}

whiptail --title "$TITLE" --yesno "This will create a new $APP LXC container and install the Alexa skill server inside it.\n\nProceed?" 11 64 || exit 130
default_settings
MODE=$(whiptail --title "$TITLE" --menu "Settings" 12 64 2 \
  default "Defaults (DHCP, host DNS, 1 CPU, 1 GB RAM, 12 GB)" \
  advanced "Advanced (choose everything)" 3>&1 1>&2 2>&3) || exit 130
if [[ "$MODE" == advanced ]]; then advanced_settings; fi

# ---------- application ----------
while :; do
  INVOCATION=$(ask "Invocation name (\"Alexa, open …\"). Lowercase letters and spaces only." "${INVOCATION:-piraten sender}")
  INVOCATION="$(echo "$INVOCATION" | tr '[:upper:]' '[:lower:]' | xargs)"
  [[ "$INVOCATION" =~ ^[a-z]+( [a-z]+)*$ ]] && break
  whiptail --title "$TITLE" --msgbox "Lowercase letters and spaces only." 8 50
done
while :; do
  BASE_URL=$(ask "Public HTTPS URL (no trailing slash) under which the server is reachable from the internet, e.g. https://alexatube.example.com" "${BASE_URL:-https://}")
  BASE_URL="${BASE_URL%/}"
  [[ "$BASE_URL" =~ ^https://[^/[:space:]]+$ ]] && break
  whiptail --title "$TITLE" --msgbox "The URL must start with https:// and contain only the host name." 8 64
done
PL_NAME=$(ask "First playlist – spoken name (leave empty to edit playlists.json later)" "")
PL_URL=""
if [[ -n "$PL_NAME" ]]; then PL_URL=$(ask "YouTube playlist URL for \"$PL_NAME\"" "https://www.youtube.com/playlist?list="); fi
TUNNEL=""; CF_API=""; TUNNEL_MODE=none
PUBLIC_HOST="${BASE_URL#https://}"
TUNNEL_MODE=$(whiptail --title "$TITLE" --default-item auto --menu "HTTPS for $PUBLIC_HOST" 15 78 3 \
  auto "Cloudflare Tunnel, fully automatic (API token: tunnel + DNS)" \
  token "Cloudflare Tunnel with an existing tunnel token" \
  none "No tunnel – I provide HTTPS myself (reverse proxy)" 3>&1 1>&2 2>&3) || exit 130
case "$TUNNEL_MODE" in
  auto) CF_API=$(ask_secret "Cloudflare API token with the permissions\n  Account › Cloudflare Tunnel › Edit\n  Zone › DNS › Edit\n(dash.cloudflare.com → My Profile → API Tokens → Create Token → Custom)") ;;
  token) TUNNEL=$(ask_secret "Cloudflare Tunnel token (Zero Trust → Networks → Tunnels):") ;;
esac
ADMIN_PW=$(ask_secret "Password for the playlist web admin at /admin (leave empty = disabled):")
SKILL_ID=$(ask "Skill ID (amzn1.ask.skill…) – leave empty if the skill does not exist yet (add to .env later)" "")

STORAGE=$(pick_storage "Storage for the container disk" rootdir)
TEMPLATE_STORAGE=$(pick_storage "Storage for the Debian template" vztmpl)

case "$TUNNEL_MODE" in
  auto) TUNNEL_LABEL="automatic: $PUBLIC_HOST → localhost:3000 (replaces its DNS record)" ;;
  token) TUNNEL_LABEL="existing tunnel token" ;;
  *) TUNNEL_LABEL="no" ;;
esac
while ! whiptail --title "$TITLE" --yes-button "Create" --no-button "Change" --yesno "\
Container:  $CTID ($HN), unprivileged, nesting
Resources:  $CORES CPU, $RAM MB RAM, $DISK GB on $STORAGE
Network:    $BRIDGE, ${NET//,/ }
DNS:        $DNS
Login:      $([[ -n "$PW" ]] && echo "root password" || echo "console auto-login (no password)")

Invocation: Alexa, open $INVOCATION
BASE_URL:   $BASE_URL
Playlist:   ${PL_NAME:-(none)}
Tunnel:     $TUNNEL_LABEL
Web admin:  $([[ -n "$ADMIN_PW" ]] && echo "yes (/admin)" || echo "no")
Skill ID:   ${SKILL_ID:-(later)}" 21 78; do
  advanced_settings
done

# ---------- create ----------
header
echo " ${BD}Log:${CL} $LOG"; echo

if [[ "$TUNNEL_MODE" == auto ]]; then
  msg_info "Setting up Cloudflare Tunnel for $PUBLIC_HOST"
  CF_ERR="$(mktemp)"
  TUNNEL="$(cf_tunnel_setup 2>"$CF_ERR")" || { cat "$CF_ERR" >>"$LOG"; die "Cloudflare: $(tail -n1 "$CF_ERR")"; }
  rm -f "$CF_ERR"
  [[ -n "$TUNNEL" ]] || die "Cloudflare returned no tunnel token."
  msg_ok "Cloudflare Tunnel alexatube-$PUBLIC_HOST → http://localhost:3000, DNS $PUBLIC_HOST"
fi

fetch_source

INVOCATION="$INVOCATION" PL_NAME="$PL_NAME" PL_URL="$PL_URL" STAGE="$STAGE" python3 - <<'PY'
import json, os, re
f = os.path.join(os.environ["STAGE"], "config/playlists.json")
d = json.load(open(f))
d["invocationName"] = os.environ["INVOCATION"]
if os.environ["PL_NAME"]:
    key = re.sub(r"[^a-z0-9]+", "-", os.environ["PL_NAME"].lower()).strip("-") or "playlist"
    d["default"] = key
    d["playlists"] = {key: {"name": os.environ["PL_NAME"], "synonyms": [], "url": os.environ["PL_URL"]}}
json.dump(d, open(f, "w"), indent=2, ensure_ascii=False)
open(f, "a").write("\n")
PY

msg_info "Looking up Debian template"
run pveam update || true
TEMPLATE="$(pveam available --section system | awk -v a="_$HOST_ARCH" '/debian-1[23]-standard/ && index($2, a) {print $2}' | sort -V | tail -1)"
[[ -n "$TEMPLATE" ]] || die "No Debian 12/13 template for $HOST_ARCH found (pveam available --section system)."
if ! pveam list "$TEMPLATE_STORAGE" | grep -q "$TEMPLATE"; then
  msg_info "Downloading $TEMPLATE"
  run pveam download "$TEMPLATE_STORAGE" "$TEMPLATE" || die "Template download failed."
fi
msg_ok "Template $TEMPLATE"

msg_info "Creating LXC container $CTID"
DESC="<div align='center'><h3>$APP</h3><p>Alexa skill for YouTube playlists</p><p><a href='https://github.com/$REPO'>github.com/$REPO</a></p></div>"
# shellcheck disable=SC2054  # the comma in nesting=1,keyctl=1 belongs to the value
CREATE=(
  "$CTID" "$TEMPLATE_STORAGE:vztmpl/$TEMPLATE"
  --hostname "$HN" --unprivileged 1 --features nesting=1,keyctl=1 --onboot 1
  --cores "$CORES" --memory "$RAM" --swap 512 --rootfs "$STORAGE:$DISK"
  --net0 "name=eth0,bridge=$BRIDGE,$NET" --nameserver "$DNS"
  --timezone host --tags alexatube --description "$DESC"
)
if [[ -n "$PW" ]]; then CREATE+=(--password "$PW"); fi
run pct create "${CREATE[@]}" || die "pct create failed."
CT_CREATED=1
msg_ok "Created LXC container $CTID"

msg_info "Starting container"
run pct start "$CTID" || die "Container $CTID does not start."
msg_ok "Started container $CTID"

net_diag() {
  {
    echo "--- network state of container $CTID ---"
    pct exec "$CTID" -- ip -4 -brief addr show eth0 2>&1 || true
    pct exec "$CTID" -- ip -4 route 2>&1 || true
    pct exec "$CTID" -- cat /etc/resolv.conf 2>&1 || true
  } | tee -a "$LOG" >&2
}
msg_info "Waiting for IPv4 address"
CT_IP=""
deadline=$((SECONDS + 60))
while (( SECONDS < deadline )); do
  CT_IP="$(timeout 5 pct exec "$CTID" -- hostname -I 2>/dev/null | tr ' ' '\n' | grep -Em1 "^$IPV4$" || true)"
  [[ -n "$CT_IP" ]] && break
  sleep 2
done
[[ -n "$CT_IP" ]] || { echo >&2; net_diag; die "No IPv4 address after 60 s – check bridge '$BRIDGE' and DHCP/static settings."; }
msg_ok "IPv4 address $CT_IP"

msg_info "Checking DNS ($DNS)"
DNS_FAILED=()
for h in deb.debian.org deb.nodesource.com nodejs.org github.com; do
  ok=0
  for _ in 1 2 3; do
    if timeout 8 pct exec "$CTID" -- getent hosts "$h" >/dev/null 2>&1; then ok=1; break; fi
    sleep 2
  done
  (( ok )) || DNS_FAILED+=("$h")
done
if (( ${#DNS_FAILED[@]} )); then
  echo >&2; net_diag
  if timeout 8 pct exec "$CTID" -- timeout 5 bash -c '</dev/tcp/1.1.1.1/443' 2>/dev/null; then
    die "Internet works, but DNS server(s) '$DNS' cannot resolve: ${DNS_FAILED[*]}. Use another DNS server (Advanced settings), e.g. your router or 1.1.1.1."
  else
    die "No internet access from the container – check gateway${GW:+ ($GW)} and firewall."
  fi
fi
msg_ok "DNS works"

if [[ -z "$PW" ]]; then
  msg_info "Enabling root auto-login on the console"
  run pct exec "$CTID" -- bash -c '
    d=/etc/systemd/system/container-getty@1.service.d
    mkdir -p "$d"
    printf "%s\n" "[Service]" "ExecStart=" \
      "ExecStart=-/sbin/agetty --autologin root --noclear --keep-baud tty%I 115200,38400,9600 \$TERM" >"$d/autologin.conf"
    systemctl daemon-reload
    systemctl restart container-getty@1.service'
  msg_ok "Console auto-login enabled"
fi

msg_info "Copying $APP into the container"
ANS="$(mktemp)"
chmod 600 "$ANS"
{
  echo "BASE_URL=$BASE_URL"
  echo "INVOCATION_NAME=$INVOCATION"
  echo "CACHE_MAX_MB=$CACHE_MB"
  if [[ -n "$SKILL_ID" ]]; then echo "SKILL_ID=$SKILL_ID"; fi
  if [[ -n "$ADMIN_PW" ]]; then echo "ADMIN_PASSWORD=$ADMIN_PW"; fi
} >"$ANS"
push_source "$CTID"
run pct push "$CTID" "$ANS" /root/answers.env --perms 600
rm -f "$ANS"
# "update" command inside the container (pinned commits fall back to main for later updates)
UPDATE_REF="$BRANCH"; [[ "$UPDATE_REF" =~ ^[0-9a-f]{7,40}$ ]] && UPDATE_REF=main
UPD="$(mktemp)"
cat >"$UPD" <<EOF
#!/usr/bin/env bash
# Updates $APP (code, yt-dlp, packages); .env, playlists and cache are kept.
set -euo pipefail
tmp="\$(mktemp -d)"; trap 'rm -rf "\$tmp"' EXIT
echo "Downloading github.com/$REPO ($UPDATE_REF) …"
curl -fsSL "https://api.github.com/repos/$REPO/tarball/$UPDATE_REF" | tar -xz -C "\$tmp" --strip-components=1
"\$tmp/deploy/install-lxc.sh"
EOF
run pct push "$CTID" "$UPD" /usr/bin/update --perms 755
rm -f "$UPD"
msg_ok "Copied $APP into the container"

msg_info "Installing $APP (packages, Node.js, ffmpeg, yt-dlp) – a few minutes, details: tail -f $LOG"
ARGS=(--answers /root/answers.env)
if [[ -n "$TUNNEL" ]]; then ARGS+=(--tunnel "$TUNNEL"); fi
run pct exec "$CTID" -- /root/alexatube/deploy/install-lxc.sh "${ARGS[@]}" || die "Installation inside the container failed."
msg_ok "Installed $APP"

msg_info "Starting $APP"
run pct exec "$CTID" -- systemctl start alexatube
HEALTH=0
for _ in $(seq 1 15); do
  if pct exec "$CTID" -- curl -fsS --max-time 2 http://localhost:3000/healthz >/dev/null 2>&1; then HEALTH=1; break; fi
  sleep 2
done
if (( HEALTH )); then msg_ok "$APP is running (healthz ok)"; else msg_warn "$APP does not answer yet – check: pct exec $CTID -- journalctl -u alexatube -n 50"; fi
if [[ -n "$TUNNEL" ]]; then
  if pct exec "$CTID" -- systemctl is-active --quiet cloudflared; then msg_ok "Cloudflare Tunnel connected"; else msg_warn "cloudflared is not running – check: pct exec $CTID -- journalctl -u cloudflared -n 50"; fi
fi

PUBLIC_OK=0
if (( HEALTH )); then
  msg_info "Checking $BASE_URL/healthz from the internet"
  for _ in $(seq 1 20); do
    if [[ "$(curl -fsS --max-time 5 "$BASE_URL/healthz" 2>/dev/null)" == ok* ]]; then PUBLIC_OK=1; break; fi
    sleep 3
  done
  if (( PUBLIC_OK )); then msg_ok "Reachable at $BASE_URL"; else msg_warn "$BASE_URL/healthz does not answer yet"; fi
fi

CT_CREATED=0
MODEL=/opt/alexatube/skill-package/interactionModels/custom/de-DE.json
STEPS=()
if (( ! PUBLIC_OK )); then
  case "$TUNNEL_MODE" in
    auto)  STEPS+=("HTTPS: $BASE_URL is not reachable yet. Wait a minute, then: curl $BASE_URL/healthz  →  ok
    Still failing: Zero Trust → Networks → Tunnels → alexatube-$PUBLIC_HOST must be HEALTHY") ;;
    token) STEPS+=("HTTPS: in Zero Trust → Networks → Tunnels, open the tunnel of THIS token (must be HEALTHY)
    → Public hostname $PUBLIC_HOST → service http://localhost:3000. Check: curl $BASE_URL/healthz  →  ok") ;;
    *)     STEPS+=("HTTPS: forward $BASE_URL to http://$CT_IP:3000 (reverse proxy). Check: curl $BASE_URL/healthz  →  ok") ;;
  esac
fi
if [[ -z "$SKILL_ID" ]]; then
  STEPS+=("Alexa Developer Console → Create Skill (Custom, Provision your own), Interfaces → Audio Player on,
    JSON Editor: paste the model (pct exec $CTID -- cat $MODEL), Build Model,
    Endpoint $BASE_URL/alexa, certificate: wildcard sub-domain (docs/SKILL-SETUP.md)")
  STEPS+=("Pin the skill ID: pct exec $CTID -- bash -c 'echo SKILL_ID=amzn1.ask.skill.… >> /opt/alexatube/.env && systemctl restart alexatube'")
else
  STEPS+=("Alexa Developer Console → your skill → JSON Editor: paste the model (pct exec $CTID -- cat $MODEL),
    Build Model; endpoint $BASE_URL/alexa")
fi
STEPS+=("\"Alexa, open $INVOCATION\"")

printf '\n%s%s %s is set up in container %s (%s, %s).%s\n\n' "$GN" "$BD" "$APP" "$CTID" "$HN" "$CT_IP" "$CL"
echo " Logs:    pct exec $CTID -- journalctl -u alexatube -f"
echo " Update:  run \"update\" inside the container"
echo
echo " Still to do:"
n=1
for s in "${STEPS[@]}"; do printf ' %d. %s\n' "$n" "$s"; n=$((n + 1)); done
echo
