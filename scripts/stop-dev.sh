#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PIDS_FILE="$ROOT_DIR/scripts/.logs/dev-pids.txt"

if [[ -f "$PIDS_FILE" ]]; then
  while IFS= read -r pid; do
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      echo "Stopped process $pid"
    fi
  done < "$PIDS_FILE"
  rm -f "$PIDS_FILE"
else
  echo "No PID file found at $PIDS_FILE"
fi

API_PORT="${API_PORT:-8080}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"

for port in "$API_PORT" "$FRONTEND_PORT"; do
  pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$pids" ]]; then
    kill $pids 2>/dev/null || true
    echo "Stopped stale listener(s) on :$port ($pids)"
  fi
done

echo "Done."
