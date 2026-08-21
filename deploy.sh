#!/usr/bin/env bash
# CliniQ VPS update script
# Usage: bash deploy.sh              (pulls origin/main and restarts)
#        bash deploy.sh <branch>     (pulls a specific branch, e.g. feature/x)
#
# Assumes:
#   - Repo cloned at /opt/cliniq (or run from repo root)
#   - Backend runs via systemd unit "cliniq-backend"
#   - Frontend is built and served by nginx from /opt/cliniq/frontend/build
#   - .env files exist at backend/.env and frontend/.env (NOT tracked in git)

set -euo pipefail

BRANCH="${1:-main}"
APP_DIR="${APP_DIR:-/opt/cliniq}"

echo "==> CliniQ deploy | branch=$BRANCH | dir=$APP_DIR"
cd "$APP_DIR"

echo "==> Fetching latest"
git fetch --all --prune
git checkout "$BRANCH"
git reset --hard "origin/$BRANCH"

echo "==> Backend deps"
cd "$APP_DIR/backend"
if [ -d "venv" ]; then
  source venv/bin/activate
else
  python3 -m venv venv
  source venv/bin/activate
fi
pip install --quiet --upgrade pip
pip install --quiet -r requirements-prod.txt --extra-index-url https://d33sy5i8bnduwe.cloudfront.net/simple/

echo "==> Frontend build"
cd "$APP_DIR/frontend"
yarn install --frozen-lockfile
yarn build

echo "==> Restarting services"
sudo systemctl restart cliniq-backend
sudo systemctl reload nginx || true

echo "==> Health check"
sleep 3
curl -fsS http://127.0.0.1:8001/api/ >/dev/null && echo "backend OK" || echo "backend FAILED (check: journalctl -u cliniq-backend -n 50)"

echo "==> Deploy complete: $(git rev-parse --short HEAD)"
