#!/usr/bin/env bash
# Installs the Homebridge app on the Raspberry Pi that runs Homebridge, for use on your home network.
# Run it from the unpacked project folder:
#
#   ./scripts/setup-local.sh
#
# It reads Homebridge's config.json to find the Homebridge UI's port and HTTPS certificate,
# installs the app to /opt/homebridge-pwa and runs it as a background service on port 8582.
# If the Homebridge UI uses HTTPS, the app reuses the same certificate.
# Safe to run again, for example after copying in a new version.
#
# Optional settings:  PORT=8600 ./scripts/setup-local.sh
#                     HB_STORAGE=/path/to/homebridge ./scripts/setup-local.sh   (folder holding config.json)

set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="/opt/homebridge-pwa"
ENV_FILE="/etc/homebridge-pwa.env"
PORT="${PORT:-8582}"
HB_STORAGE="${HB_STORAGE:-}"

step() { printf '\n\033[1;34m==>\033[0m %s\n' "$1"; }
warn() { printf '\033[1;33mNote:\033[0m %s\n' "$1"; }
fail() { printf '\033[1;31mError:\033[0m %s\n' "$1" >&2; exit 1; }

SUDO=""
[ "$(id -u)" -eq 0 ] || SUDO="sudo"
# Without passwordless sudo (for example in the Homebridge UI's terminal), install for this user only:
# the app goes in ~/.homebridge-pwa and starts on boot from this user's crontab.
USER_MODE=""
if [ -n "$SUDO" ] && ! sudo -n true 2>/dev/null; then
  USER_MODE=1
  SUDO=""
  INSTALL_DIR="$HOME/.homebridge-pwa"
  ENV_FILE="$INSTALL_DIR/app.env"
fi
[ -n "$USER_MODE" ] || command -v systemctl >/dev/null || fail "This script needs systemd (Raspberry Pi OS, Debian, Ubuntu)."

# The Homebridge Raspberry Pi image keeps its own Node.js in /opt/homebridge/bin, off the PATH.
NODE="$(command -v node || true)"
[ -n "$NODE" ] || { [ -x /opt/homebridge/bin/node ] && NODE=/opt/homebridge/bin/node; }
[ -n "$NODE" ] || fail "Couldn't find Node.js. Is this the machine that runs Homebridge?"
echo "Using Node.js $("$NODE" --version) at $NODE"

step "Checking the app build"
if [ ! -f "$APP_DIR/dist/index.html" ]; then
  NPM="$(command -v npm || true)"
  [ -n "$NPM" ] || { [ -x /opt/homebridge/bin/npm ] && NPM=/opt/homebridge/bin/npm; }
  [ -n "$NPM" ] || fail "No build found and npm isn't available. Use the pre-built bundle instead."
  (cd "$APP_DIR" && PATH="$(dirname "$NODE"):$PATH" "$NPM" install --no-audit --no-fund && PATH="$(dirname "$NODE"):$PATH" "$NPM" run build)
else
  echo "Pre-built app found."
fi

step "Reading your Homebridge settings"
if [ -z "$HB_STORAGE" ]; then
  for d in /var/lib/homebridge "$HOME/.homebridge" /home/pi/.homebridge /homebridge; do
    if $SUDO test -f "$d/config.json"; then HB_STORAGE="$d"; break; fi
  done
fi
[ -n "$HB_STORAGE" ] || fail "Couldn't find Homebridge's config.json. Rerun with HB_STORAGE=/folder/that/holds/it"
echo "Found $HB_STORAGE/config.json"

# Pull the Homebridge UI's port and certificate out of config.json (the "config" platform).
SETTINGS="$($SUDO cat "$HB_STORAGE/config.json" | "$NODE" -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const cfg = JSON.parse(s);
    const ui = (cfg.platforms || []).find((p) => p.platform === "config") || {};
    const ssl = ui.ssl || {};
    const https = !!((ssl.key && ssl.cert) || ssl.pfx);
    const q = (v) => "\"" + String(v).replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"";
    const out = { HOMEBRIDGE_URL: `${https ? "https" : "http"}://localhost:${ui.port || 8581}` };
    if (ssl.pfx) { out.TLS_PFX = ssl.pfx; if (ssl.passphrase) out.TLS_PASSPHRASE = ssl.passphrase; }
    else if (https) { out.TLS_KEY = ssl.key; out.TLS_CERT = ssl.cert; }
    for (const [k, v] of Object.entries(out)) console.log(`${k}=${q(v)}`);
  });')"
echo "$SETTINGS" | grep -v PASSPHRASE | sed 's/^/  /'

# Paths in config.json may be relative to the Homebridge storage folder.
abs() { case "$1" in /*) echo "$1" ;; *) echo "$HB_STORAGE/$1" ;; esac; }
value() { echo "$SETTINGS" | sed -n "s/^$1=\"\(.*\)\"$/\1/p"; }
TLS_FILE=""
for k in TLS_PFX TLS_KEY TLS_CERT; do
  v="$(value "$k")"
  if [ -n "$v" ]; then
    p="$(abs "$v")"
    $SUDO test -r "$p" || fail "Homebridge's certificate file $p doesn't exist."
    SETTINGS="$(echo "$SETTINGS" | sed "s#^$k=.*#$k=\"$p\"#")"
    [ "$k" = "TLS_CERT" ] || TLS_FILE="$p"
  fi
done

# Run as whoever can read the certificate (the homebridge user on the Pi image).
if [ -n "$USER_MODE" ]; then
  RUN_USER="$(id -un)"
elif [ -n "$TLS_FILE" ]; then
  RUN_USER="$($SUDO stat -c %U "$TLS_FILE")"
elif id homebridge >/dev/null 2>&1; then
  RUN_USER="homebridge"
else
  RUN_USER="${SUDO_USER:-$(id -un)}"
fi
[ "$RUN_USER" != "root" ] || warn "The app will run as root, because root owns the certificate file."

step "Installing to $INSTALL_DIR"
$SUDO mkdir -p "$INSTALL_DIR"
$SUDO rm -rf "$INSTALL_DIR/dist" "$INSTALL_DIR/server"
$SUDO cp -r "$APP_DIR/dist" "$APP_DIR/server" "$INSTALL_DIR/"
$SUDO chmod -R a+rX "$INSTALL_DIR/dist" "$INSTALL_DIR/server"
# Layouts, activity and notification settings live here and survive updates.
$SUDO mkdir -p "$INSTALL_DIR/data"
$SUDO chmod 700 "$INSTALL_DIR/data"
[ -n "$USER_MODE" ] || $SUDO chown "$RUN_USER" "$INSTALL_DIR/data"

{
  echo "PORT=$PORT"
  echo "HOST=0.0.0.0"
  echo "DATA_DIR=\"$INSTALL_DIR/data\""
  echo "HB_STORAGE=\"$HB_STORAGE\""
  echo "$SETTINGS"
} | $SUDO tee "$ENV_FILE" >/dev/null
$SUDO chmod 600 "$ENV_FILE"

LOG_HINT="journalctl -u homebridge-pwa -n 50"
if [ -n "$USER_MODE" ]; then
  LOG_HINT="tail -n 50 $INSTALL_DIR/app.log"
  cat > "$INSTALL_DIR/start.sh" <<EOF
#!/bin/sh
# Starts the Homebridge app. Run on boot from crontab (@reboot).
cd "$INSTALL_DIR" || exit 1
set -a; . "$ENV_FILE"; set +a
echo \$\$ > "$INSTALL_DIR/app.pid"
exec "$NODE" server/server.mjs >> "$INSTALL_DIR/app.log" 2>&1
EOF
  chmod 755 "$INSTALL_DIR/start.sh"

  step "Starting the app (runs as $RUN_USER, starts on boot)"
  if [ -f "$INSTALL_DIR/app.pid" ]; then kill "$(cat "$INSTALL_DIR/app.pid")" 2>/dev/null || true; sleep 1; fi
  if command -v crontab >/dev/null; then
    { crontab -l 2>/dev/null | grep -v 'homebridge-pwa-start' || true; echo "@reboot $INSTALL_DIR/start.sh # homebridge-pwa-start"; } | crontab -
  else
    warn "crontab isn't available, so the app won't start by itself after a reboot. Run $INSTALL_DIR/start.sh to start it."
  fi
  nohup setsid "$INSTALL_DIR/start.sh" >/dev/null 2>&1 < /dev/null &
else
$SUDO tee /etc/systemd/system/homebridge-pwa.service >/dev/null <<EOF
[Unit]
Description=Homebridge PWA
After=network-online.target homebridge.service
Wants=network-online.target

[Service]
WorkingDirectory=$INSTALL_DIR
ExecStart=$NODE server/server.mjs
EnvironmentFile=$ENV_FILE
Restart=on-failure
User=$RUN_USER

[Install]
WantedBy=multi-user.target
EOF

step "Starting the app (runs as $RUN_USER, starts on boot)"
$SUDO systemctl daemon-reload
$SUDO systemctl enable homebridge-pwa >/dev/null 2>&1
$SUDO systemctl restart homebridge-pwa
fi

SCHEME="http"; [ -n "$TLS_FILE" ] && SCHEME="https"
ok=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsk -o /dev/null "$SCHEME://127.0.0.1:$PORT/"; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || fail "The app didn't start. See: $LOG_HINT"
if curl -fsSk -o /dev/null "$SCHEME://127.0.0.1:$PORT/api/auth/settings"; then
  echo "The app can reach the Homebridge UI."
else
  warn "The app is running but can't reach the Homebridge UI at $(value HOMEBRIDGE_URL). See: $LOG_HINT"
fi

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
step "Done"
cat <<EOF

Open this in Safari on your iPhone (on your home Wi-Fi):

    $SCHEME://${IP:-<pi-address>}:$PORT

Sign in with your Homebridge UI account, then tap Share → Add to Home Screen.
EOF
if [ "$SCHEME" = "https" ]; then
  echo "It uses the same certificate as your Homebridge UI, so if Safari opens the Homebridge UI"
  echo "without a warning, this works too, with offline loading and the Home Screen badge."
else
  warn "Your Homebridge UI uses plain HTTP, so the app does too. It works from the Home Screen, but iOS turns off offline loading and the badge."
fi
