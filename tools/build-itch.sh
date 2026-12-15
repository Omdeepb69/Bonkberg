#!/usr/bin/env bash
# Builds the itch.io upload: an HTML5 zip (index.html at the root, relative paths) that plays online
# through the Bonkberg server. Override the server with BONKBERG_SERVER (https://... of the Node server).
set -euo pipefail
cd "$(dirname "$0")/.."
SERVER="${BONKBERG_SERVER:-https://bonkberg.onrender.com}"
WS="${SERVER/https:/wss:}"; WS="${WS/http:/ws:}"
rm -rf dist-itch bonkberg-itch.zip
npx tsc --noEmit -p .
VITE_GOATCOUNTER="${GOATCOUNTER:-}" VITE_SERVER_URL="$WS/ws" VITE_SHARE_URL="$SERVER/" npx vite build --base=./ --outDir dist-itch
rm -f dist-itch/manifest.webmanifest   # itch shows the game in its own page; no install prompt from inside an iframe
sed -i "/rel=\"manifest\"/d" dist-itch/index.html
(cd dist-itch && zip -qr ../bonkberg-itch.zip .)
echo "itch.io zip: $(pwd)/bonkberg-itch.zip ($(du -h bonkberg-itch.zip | cut -f1)), server $SERVER"
