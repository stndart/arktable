#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
INSTALL_DIR="${INSTALL_DIR:-/opt/arktable-backup}"
CONFIG_DIR="/etc/arktable-backup"
SERVICE_USER="${SERVICE_USER:-arktable}"

ask() { local p="$1" d="${2:-}"; local v; read -r -p "$p${d:+ [$d]}: " v || true; echo "${v:-$d}"; }
ask_secret() { local p="$1" d="${2:-}"; local v; read -r -s -p "$p${d:+ [$d]}: " v || true; echo; echo "${v:-$d}"; }

echo "==> Arktable backup server install"
apt-get update -y
apt-get install -y build-essential python3
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

PORT="$(ask 'Backup listen port' '3099')"
DATA="$(ask 'Backup data dir' "$INSTALL_DIR/data")"
USER="$(ask 'Basic auth user' 'instance1')"
PASS="$(ask_secret 'Basic auth password' "$(openssl rand -hex 12)")"
DOMAIN="$(ask 'server_name / Host clients will send' 'backup.example.com')"

mkdir -p "$INSTALL_DIR" "$CONFIG_DIR" "$DATA"
rsync -a --delete --exclude node_modules --exclude .git --exclude data "$REPO_ROOT/" "$INSTALL_DIR/"
id -u "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --home "$INSTALL_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
chown -R "$SERVICE_USER:$SERVICE_USER" "$INSTALL_DIR" "$DATA"

cat > "$CONFIG_DIR/config.env" <<EOF
BACKUP_PORT=$PORT
BACKUP_DATA_DIR=$DATA
BACKUP_AUTH_USER=$USER
BACKUP_AUTH_PASSWORD=$PASS
EOF
chmod 600 "$CONFIG_DIR/config.env"

cd "$INSTALL_DIR"
sudo -u "$SERVICE_USER" npm install
sudo -u "$SERVICE_USER" npx tsc -p tsconfig.server.json || sudo -u "$SERVICE_USER" npm run build

cat > /etc/systemd/system/arktable-backup.service <<EOF
[Unit]
Description=Arktable Backup
After=network.target
[Service]
Type=simple
User=$SERVICE_USER
WorkingDirectory=$INSTALL_DIR
EnvironmentFile=$CONFIG_DIR/config.env
ExecStart=/usr/bin/npx tsx $INSTALL_DIR/backup/index.ts
Restart=on-failure
[Install]
WantedBy=multi-user.target
EOF

if command -v nginx >/dev/null 2>&1; then
  cat > /etc/nginx/sites-available/arktable-backup.conf <<NGX
server {
  listen 80;
  server_name $DOMAIN;
  location / {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
  }
}
NGX
  ln -sfn /etc/nginx/sites-available/arktable-backup.conf /etc/nginx/sites-enabled/arktable-backup.conf
  nginx -t && systemctl reload nginx || true
fi

systemctl daemon-reload
systemctl enable --now arktable-backup.service
echo "Backup listening on :$PORT — clients should use IP + Host: $DOMAIN"
