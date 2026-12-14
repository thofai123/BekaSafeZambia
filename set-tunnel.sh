#!/usr/bin/env bash
# Points the mobile app at a BEKA API and checks the phone will be able to reach it.
# The address is baked into the APK at build time, so run this before every build.
#
#   ./set-tunnel.sh                                   live API (release builds)
#   ./set-tunnel.sh https://xxxx.trycloudflare.com    your local backend through a quick tunnel
#
# Only build when it prints "OK to build".
set -euo pipefail

PROD="https://app.safe4all.online/api"
URL="${1:-$PROD}"
URL="${URL%/}"

case "$URL" in
  https://*) ;;
  *) echo "Give a full https:// address, or nothing for the live API ($PROD)."; exit 1 ;;
esac

APP_JSON="$(cd "$(dirname "$0")" && pwd)/mobile/app.json"
sed -i -E "s#(\"apiUrl\"[[:space:]]*:[[:space:]]*\")[^\"]*(\")#\1$URL\2#" "$APP_JSON"
grep -n '"apiUrl"' "$APP_JSON"

if curl -sf -m 10 "$URL/health" >/dev/null; then
  echo "Backend reachable at $URL - OK to build."
else
  echo "NOT reachable at $URL/health. Do not build yet."
  echo "(A new tunnel can take a few seconds. Wait and run this again.)"
  exit 1
fi

if [ "$URL" != "$PROD" ]; then
  echo "Note: this is a temporary address. Do not commit mobile/app.json."
  echo "Before a release build, run ./set-tunnel.sh with no address."
fi
