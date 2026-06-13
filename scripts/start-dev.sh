#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
LOG_DIR="$ROOT_DIR/scripts/.logs"
mkdir -p "$LOG_DIR"

API_LOG="$LOG_DIR/api-dev.log"
WEB_LOG="$LOG_DIR/web-dev.log"
PIDS_FILE="$LOG_DIR/dev-pids.txt"

echo "== ClinIQ dev startup =="
echo "Repo: $ROOT_DIR"

require_env() {
  local var_name="$1"
  if [[ -z "${!var_name:-}" ]]; then
    echo "Missing required env var: $var_name"
    exit 1
  fi
}

require_env "DATABASE_URL"
require_env "AI_INTEGRATIONS_OPENAI_BASE_URL"
require_env "AI_INTEGRATIONS_OPENAI_API_KEY"

export USE_WHISPER_PIPELINE="${USE_WHISPER_PIPELINE:-true}"
export VITE_USE_WHISPER_PIPELINE="${VITE_USE_WHISPER_PIPELINE:-true}"
export API_PORT="${API_PORT:-8080}"
export FRONTEND_PORT="${FRONTEND_PORT:-5173}"
export BASE_PATH="${BASE_PATH:-/}"

cd "$ROOT_DIR"

cleanup_stale_listener() {
  local port="$1"
  local pids
  pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$pids" ]]; then
    echo "Cleaning stale listener(s) on :$port -> $pids"
    kill $pids 2>/dev/null || true
    sleep 0.5
    local stubborn
    stubborn="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
    if [[ -n "$stubborn" ]]; then
      echo "Force-killing stubborn listener(s) on :$port -> $stubborn"
      kill -9 $stubborn 2>/dev/null || true
    fi
  fi
}

cleanup_stale_listener "$API_PORT"
cleanup_stale_listener "$FRONTEND_PORT"

# Tailwind/Vite can leave a hung process that still owns a port but never serves responses.
# Clean all leftover Vite dev processes before starting fresh.
stale_vite_pids="$(pgrep -f "vite/bin/vite.js" || true)"
if [[ -n "$stale_vite_pids" ]]; then
  echo "Cleaning stale Vite process(es): $stale_vite_pids"
  kill $stale_vite_pids 2>/dev/null || true
  sleep 0.5
  stubborn_vite_pids="$(pgrep -f "vite/bin/vite.js" || true)"
  if [[ -n "$stubborn_vite_pids" ]]; then
    echo "Force-killing stale Vite process(es): $stubborn_vite_pids"
    kill -9 $stubborn_vite_pids 2>/dev/null || true
  fi
fi

if [[ "$USE_WHISPER_PIPELINE" == "true" ]]; then
  if ! command -v ffmpeg >/dev/null 2>&1; then
    echo "Whisper pipeline is enabled but ffmpeg is not installed."
    echo "Install ffmpeg (macOS): brew install ffmpeg"
    echo "Or disable Whisper for now: USE_WHISPER_PIPELINE=false VITE_USE_WHISPER_PIPELINE=false bash scripts/start-dev.sh"
    exit 1
  fi
fi

echo "Installing deps (if needed)..."
COREPACK_ENABLE_AUTO_PIN=0 corepack pnpm install >/dev/null

echo "Building API..."
COREPACK_ENABLE_AUTO_PIN=0 corepack pnpm --filter @workspace/api-server build >/dev/null

echo "Starting API on :$API_PORT ..."
PORT="$API_PORT" USE_WHISPER_PIPELINE="$USE_WHISPER_PIPELINE" \
  node --enable-source-maps ./artifacts/api-server/dist/index.mjs >"$API_LOG" 2>&1 &
API_PID=$!

sleep 1
if ! kill -0 "$API_PID" 2>/dev/null; then
  echo "API failed to start. Log:"
  tail -n 50 "$API_LOG" || true
  exit 1
fi

echo "Starting frontend on :$FRONTEND_PORT ..."
COREPACK_ENABLE_AUTO_PIN=0 PORT="$FRONTEND_PORT" BASE_PATH="$BASE_PATH" VITE_USE_WHISPER_PIPELINE="$VITE_USE_WHISPER_PIPELINE" \
  corepack pnpm --filter @workspace/cliniq dev >"$WEB_LOG" 2>&1 &
WEB_PID=$!

sleep 1
if ! kill -0 "$WEB_PID" 2>/dev/null; then
  echo "Frontend failed to start. Log:"
  tail -n 80 "$WEB_LOG" || true
  kill "$API_PID" 2>/dev/null || true
  exit 1
fi

printf "%s\n%s\n" "$API_PID" "$WEB_PID" >"$PIDS_FILE"

for _ in {1..12}; do
  if curl -s --max-time 1 "http://127.0.0.1:$FRONTEND_PORT/" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

WEB_PORT="$FRONTEND_PORT"

if ! curl -s --max-time 2 "http://127.0.0.1:$WEB_PORT/" >/dev/null 2>&1; then
  echo "Frontend process is running but not reachable on :$WEB_PORT"
  echo "Web log tail:"
  tail -n 80 "$WEB_LOG" || true
  kill "$WEB_PID" 2>/dev/null || true
  kill "$API_PID" 2>/dev/null || true
  exit 1
fi

echo ""
echo "Started successfully."
echo "Frontend:      http://localhost:$WEB_PORT"
echo "API health:    http://localhost:$API_PORT/api/healthz"
echo "System health: http://localhost:$API_PORT/api/system-health"
echo ""
echo "Logs:"
echo "  API: $API_LOG"
echo "  Web: $WEB_LOG"
echo ""
echo "To stop: bash scripts/stop-dev.sh"
