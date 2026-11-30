#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/pdftion-local"
BRANCH="${1:-main}"
SERVICE_NAME="pdftion-local"

cd "$APP_DIR"
echo "==> Pulling latest commits from origin/$BRANCH..."
git fetch origin
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

echo "==> Installing dependencies & rebuilding..."
npm ci
npm run build

echo "==> Restarting systemd service ($SERVICE_NAME)..."
systemctl restart "$SERVICE_NAME"
systemctl --no-pager -l status "$SERVICE_NAME" | head -n 15
echo "==> Done! Live at https://74.113.235.116:8443/"
