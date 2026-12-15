#!/usr/bin/env bash
# Builds and tests the app, then packs release/homebridge-pwa-local.tar.gz, which install.sh downloads.
# Stops without touching the release if anything fails.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
OUT=release/homebridge-pwa-local.tar.gz
npm run build
npm test
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
tar -xzf "$OUT" -C "$tmp" homebridge-pwa/INSTALL.txt # the only file that lives just in the bundle
cp -R dist server README.md "$tmp/homebridge-pwa/"
mkdir "$tmp/homebridge-pwa/scripts"
cp scripts/setup-local.sh "$tmp/homebridge-pwa/scripts/"
find "$tmp" -name .DS_Store -delete
COPYFILE_DISABLE=1 tar --no-xattrs --uid 0 --gid 0 -czf "$tmp/new.tar.gz" -C "$tmp" homebridge-pwa
mv "$tmp/new.tar.gz" "$OUT"
echo "Packed $OUT"
