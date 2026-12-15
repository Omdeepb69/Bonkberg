#!/usr/bin/env bash
# Starts a throwaway server on a spare port, runs the protocol tests, stops it.
set -euo pipefail
PORT=${TEST_PORT:-4619}
# node --import tsx: one process, so the trap below really stops the server
PORT=$PORT HOST=127.0.0.1 EMPTY_ROOM_MS=3000 node --import tsx server/index.ts > /dev/null 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
if lsof -ti tcp:$PORT -sTCP:LISTEN >/dev/null 2>&1 && ! kill -0 $PID 2>/dev/null; then echo "port $PORT busy" >&2; exit 2; fi
for i in $(seq 1 50); do curl -sf "http://127.0.0.1:$PORT/healthz" >/dev/null && break; sleep 0.2; done
node tools/protocol.test.mjs "ws://127.0.0.1:$PORT/ws"
