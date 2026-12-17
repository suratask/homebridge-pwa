#!/usr/bin/env bash
# Puts the Homebridge app online at an address of your own through a Cloudflare Tunnel.
# Run on your Homebridge machine (Raspberry Pi or other Debian/Ubuntu Linux), from the project folder:
#
#   ./scripts/setup-cloudflare.sh bridge.example.com    # a hostname on your own Cloudflare domain
#
# Safe to run again: steps that are already done are skipped.
# Afterwards, protect the address with Cloudflare Access (see docs/CLOUDFLARE.md). Do that before you use it.

set -euo pipefail

HOSTNAME_FQDN="${1:-}"
TUNNEL_NAME="homebridge-bridge"
APP_PORT="${PORT:-8582}"
HOMEBRIDGE_URL="${HOMEBRIDGE_URL:-http://localhost:8581}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="$(id -un)"

step() { printf '\n\033[1;34m==>\033[0m %s\n' "$1"; }
fail() { printf '\033[1;31mError:\033[0m %s\n' "$1" >&2; exit 1; }

[[ "$HOSTNAME_FQDN" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] || fail "Say which address to use, on a domain in your own Cloudflare account. For example: $0 bridge.example.com"
[[ ! "$HOSTNAME_FQDN" =~ (^|\.)example\.(com|net|org)$ ]] || fail "$HOSTNAME_FQDN is only an example. Use a domain in your own Cloudflare account."
[ "$(id -u)" -ne 0 ] || fail "Run this as your normal user (it asks for sudo when needed), not as root."
command -v node >/dev/null || fail "Node.js is not installed. Homebridge machines normally have it: check that you're on the right one."
command -v systemctl >/dev/null || fail "This script needs systemd (Raspberry Pi OS, Debian, Ubuntu)."

[ ! -d "$HOME/.homebridge-tunnel" ] || fail "A tunnel is already installed in ~/.homebridge-tunnel. See docs/CLOUDFLARE.md, \"Without admin rights\"."

# The app may already be installed by setup-local.sh. If so, keep it and only add the tunnel.
# It serves HTTPS when the Homebridge UI does, with a certificate that is usually self-signed.
ORIGIN="http://127.0.0.1:$APP_PORT"
ORIGIN_TLS=""
EXISTING=""
if ! grep -qsxF "WorkingDirectory=$APP_DIR" /etc/systemd/system/homebridge-pwa.service; then
  if curl -fs -m 5 -o /dev/null "http://127.0.0.1:$APP_PORT/"; then
    EXISTING=1
  elif curl -fsk -m 5 -o /dev/null "https://127.0.0.1:$APP_PORT/"; then
    EXISTING=1
    ORIGIN="https://127.0.0.1:$APP_PORT"
    ORIGIN_TLS=$'\n    originRequest:\n      noTLSVerify: true'
  elif [ -e /etc/systemd/system/homebridge-pwa.service ] || [ -d "$HOME/.homebridge-pwa" ]; then
    fail "The app is installed but isn't answering on port $APP_PORT. Start it first, or set PORT to the port it uses."
  fi
fi

if [ -n "$EXISTING" ]; then
  step "Using the app already running at $ORIGIN"
else
step "Building the app"
cd "$APP_DIR"
npm install --no-audit --no-fund
npm run build

step "Running the app in the background (port $APP_PORT, only reachable through the tunnel)"
sudo tee /etc/systemd/system/homebridge-pwa.service >/dev/null <<EOF
[Unit]
Description=Homebridge PWA
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=$APP_DIR
ExecStart=$(command -v node) server/server.mjs
Environment=PORT=$APP_PORT
Environment=HOST=127.0.0.1
Environment=HOMEBRIDGE_URL=$HOMEBRIDGE_URL
Restart=on-failure
User=$RUN_USER

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now homebridge-pwa
sudo systemctl restart homebridge-pwa
sleep 1
curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/" || fail "The app didn't start. See: journalctl -u homebridge-pwa -n 50"
fi

step "Installing cloudflared"
if ! command -v cloudflared >/dev/null; then
  sudo mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
  echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' \
    | sudo tee /etc/apt/sources.list.d/cloudflared.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y cloudflared
else
  echo "Already installed: $(cloudflared --version 2>&1 | head -1)"
fi

step "Connecting cloudflared to your Cloudflare account"
if [ ! -f "$HOME/.cloudflared/cert.pem" ]; then
  echo "A link opens (or is printed). Sign in to Cloudflare and choose the domain for $HOSTNAME_FQDN."
  cloudflared tunnel login
else
  echo "Already connected."
fi

step "Creating the tunnel \"$TUNNEL_NAME\""
tunnel_id() {
  cloudflared tunnel list --name "$TUNNEL_NAME" --output json 2>/dev/null \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const t=JSON.parse(s||"[]")||[];process.stdout.write(t[0]?.id??"")})'
}
TUNNEL_ID="$(tunnel_id)"
if [ -z "$TUNNEL_ID" ]; then
  cloudflared tunnel create "$TUNNEL_NAME"
  TUNNEL_ID="$(tunnel_id)"
fi
[ -n "$TUNNEL_ID" ] || fail "Couldn't find the tunnel after creating it. Run: cloudflared tunnel list"
echo "Tunnel ID: $TUNNEL_ID"
[ -f "$HOME/.cloudflared/$TUNNEL_ID.json" ] || fail "The tunnel's key file ~/.cloudflared/$TUNNEL_ID.json is missing. It is only written on the machine that created the tunnel."

step "Pointing $HOSTNAME_FQDN at the tunnel"
cloudflared tunnel route dns --overwrite-dns "$TUNNEL_NAME" "$HOSTNAME_FQDN"

step "Running the tunnel in the background"
sudo mkdir -p /etc/cloudflared
sudo cp "$HOME/.cloudflared/$TUNNEL_ID.json" "/etc/cloudflared/$TUNNEL_ID.json"
sudo chmod 600 "/etc/cloudflared/$TUNNEL_ID.json"
sudo tee /etc/cloudflared/config.yml >/dev/null <<EOF
tunnel: $TUNNEL_ID
credentials-file: /etc/cloudflared/$TUNNEL_ID.json
ingress:
  - hostname: $HOSTNAME_FQDN
    service: $ORIGIN$ORIGIN_TLS
  - service: http_status:404
EOF
if systemctl cat cloudflared.service >/dev/null 2>&1; then
  sudo systemctl restart cloudflared
else
  sudo cloudflared --config /etc/cloudflared/config.yml service install
fi

step "Done"
cat <<EOF

The app is starting at:  https://$HOSTNAME_FQDN
(The DNS record can take a minute or two to work.)

Before you use it, put Cloudflare Access in front of it, so only you can reach the page:
see docs/CLOUDFLARE.md, "Lock it down with Cloudflare Access".

Useful commands:
  systemctl status homebridge-pwa cloudflared
  journalctl -u cloudflared -f
EOF
