#!/usr/bin/env bash
set -euo pipefail

# Git-based initial deployment for PDFtion Local on Ubuntu/Debian VPS
# Serves on dedicated HTTPS port (default 8443) so existing port 80/443 services remain untouched.
# Usage: bash deploy/setup-vps.sh <GIT_REPO_URL> [BRANCH] [PUBLIC_IP] [HTTPS_PORT]

REPO_URL="${1:-https://github.com/Kanomu88/Local_Web.git}"
BRANCH="${2:-main}"
PUBLIC_IP="${3:-74.113.235.116}"
HTTPS_PORT="${4:-8443}"
APP_DIR="/opt/pdftion-local"
SERVICE_NAME="pdftion-local"
CERT_DIR="/etc/letsencrypt/live/${PUBLIC_IP}"

echo "==> [1/6] Installing system packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y git curl ca-certificates gnupg nginx python3 python3-venv python3-pip ffmpeg fonts-noto-core fonts-noto-cjk fonts-thai-tlwg

# Ensure Node.js >= 20 and npm are available without breaking existing /usr/bin/node
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if ! command -v npm >/dev/null 2>&1; then
  apt-get install -y npm
fi

# Install Google Chrome stable (.deb) if no Chrome/Chromium binary is present
if ! command -v google-chrome-stable >/dev/null 2>&1 && ! command -v google-chrome >/dev/null 2>&1 && ! command -v chromium >/dev/null 2>&1; then
  TMP_DEB="$(mktemp /tmp/google-chrome-XXXX.deb)"
  curl -fsSL "https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb" -o "$TMP_DEB"
  apt-get install -y "$TMP_DEB" || (apt-get -f install -y && dpkg -i "$TMP_DEB")
  rm -f "$TMP_DEB"
fi

echo "==> [2/6] Cloning/updating repository in $APP_DIR..."
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR"
  git fetch origin
  git checkout "$BRANCH"
  git pull --ff-only origin "$BRANCH"
else
  rm -rf "$APP_DIR"
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  cd "$APP_DIR"
fi

echo "==> [3/6] Setting up Python .venv (rembg, onnxruntime, pillow, numpy, yt-dlp)..."
if [ ! -d "$APP_DIR/.venv" ]; then
  python3 -m venv "$APP_DIR/.venv"
fi
"$APP_DIR/.venv/bin/pip" install --upgrade pip
"$APP_DIR/.venv/bin/pip" install "rembg[cpu]" onnxruntime pillow numpy yt-dlp

echo "==> [4/6] Installing Node dependencies & building Next.js..."
cd "$APP_DIR"
npm ci
npm run build

echo "==> [5/6] Configuring systemd service ($SERVICE_NAME on 127.0.0.1:3000)..."
cat >/etc/systemd/system/${SERVICE_NAME}.service <<EOF
[Unit]
Description=PDFtion Local (Next.js Studio)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=HOSTNAME=127.0.0.1
Environment=PYTHON_PATH=${APP_DIR}/.venv/bin/python
Environment=YTDLP_PATH=${APP_DIR}/.venv/bin/yt-dlp
ExecStart=${APP_DIR}/node_modules/.bin/next start -H 127.0.0.1 -p 3000
Restart=on-failure
RestartSec=3
TimeoutStopSec=20

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "${SERVICE_NAME}"
systemctl restart "${SERVICE_NAME}"

echo "==> [6/6] Configuring Nginx reverse proxy on ${PUBLIC_IP}:${HTTPS_PORT}..."
if [ -f "${CERT_DIR}/fullchain.pem" ] && [ -f "${CERT_DIR}/privkey.pem" ]; then
  cat >/etc/nginx/sites-available/${SERVICE_NAME} <<EOF
server {
    listen ${PUBLIC_IP}:${HTTPS_PORT} ssl;
    http2 on;
    server_name ${PUBLIC_IP};
    server_tokens off;

    ssl_certificate ${CERT_DIR}/fullchain.pem;
    ssl_certificate_key ${CERT_DIR}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:pdftion_tls:5m;

    # Redirect plain HTTP requests sent to the HTTPS port automatically
    error_page 497 =308 https://\$host:${HTTPS_PORT}\$request_uri;

    client_max_body_size 500M;
    proxy_read_timeout 300s;
    proxy_connect_timeout 60s;
    proxy_send_timeout 300s;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;
    }
}
EOF
  SCHEME="https"
else
  cat >/etc/nginx/sites-available/${SERVICE_NAME} <<EOF
server {
    listen ${PUBLIC_IP}:${HTTPS_PORT};
    server_name ${PUBLIC_IP};
    server_tokens off;

    client_max_body_size 500M;
    proxy_read_timeout 300s;
    proxy_connect_timeout 60s;
    proxy_send_timeout 300s;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
    }
}
EOF
  SCHEME="http"
fi

ln -sf /etc/nginx/sites-available/${SERVICE_NAME} /etc/nginx/sites-enabled/${SERVICE_NAME}
nginx -t
systemctl reload nginx

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow proto tcp from any to "${PUBLIC_IP}" port "${HTTPS_PORT}" comment "PDFtion Local HTTPS"
fi

echo ""
echo "=============================================="
echo " PDFtion Local deployed successfully!"
echo " URL: ${SCHEME}://${PUBLIC_IP}:${HTTPS_PORT}/"
echo " Update anytime with: bash ${APP_DIR}/deploy/update-vps.sh"
echo "=============================================="
