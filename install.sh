#!/usr/bin/env bash
# One-line installer for the Homebridge app. Paste this into the Homebridge UI's Terminal
# (or an SSH session on the Raspberry Pi that runs Homebridge):
#
#   curl -fsSL https://raw.githubusercontent.com/suratask/homebridge-pwa/main/install.sh | bash
#
# It downloads the pre-built app and runs scripts/setup-local.sh. Safe to run again to update.

set -euo pipefail

main() {
  local url="https://raw.githubusercontent.com/suratask/homebridge-pwa/main/release/homebridge-pwa-local.tar.gz"
  local dir="$HOME/.homebridge-pwa-download"
  echo "Downloading the Homebridge app…"
  rm -rf "$dir"
  mkdir -p "$dir"
  curl -fsSL "$url" | tar xz -C "$dir"
  cd "$dir/homebridge-pwa"
  ./scripts/setup-local.sh
}

# Everything runs from main, so a download cut off halfway can't run half a script.
main "$@"
