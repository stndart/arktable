#!/usr/bin/env bash
# Arktable Ubuntu 22.04 installer
set -euo pipefail

MODE="${1:-}"
APP_NAME="arktable"
INSTALL_DIR="${INSTALL_DIR:-/opt/arktable}"
CONFIG_DIR="/etc/arktable"
SERVICE_USER="${SERVICE_USER:-arktable}"

ask() {
  local prompt="$1" default="${2:-}"
  local val
  if [[ -n "$default" ]]; then
    read -r -p "$prompt [$default]: " val || true
    echo "${val:-$default}"
  else
    read -r -p "$prompt: " val
    echo "$val"
  fi
}

ask_secret() {
  local prompt="$1" default="${2:-}"
  local val
  read -r -s -p "$prompt${default:+ [$default]}: " val || true
  echo
  echo "${val:-$default}"
}

if [[ -z "$MODE" ]]; then
  echo "Arktable install modes:"
  echo "  1) http"
  echo "  2) nginx-bundle"
  echo "  3) nginx-certbot-bundle"
  echo "  4) nginx-integration"
  echo "  5) nginx-certbot-integration"
  MODE="$(ask 'Choose mode (http/nginx-bundle/nginx-certbot-bundle/nginx-integration/nginx-certbot-integration)' 'http')"
fi

echo "==> Installing Arktable ($MODE)"

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
  echo "==> Installing Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

apt-get update -y
apt-get install -y build-essential python3 git

PORT="$(ask 'Listen port' '3000')"
HOST="$(ask 'Bind host' '127.0.0.1')"
BASE_PATH="$(ask 'Base path (/ or /arktable)' '/')"
PUBLIC_ORIGIN="$(ask 'Public origin (https://example.com)' "http://$(hostname -f):$PORT")"
DATA_DIR="$(ask 'Data directory' "$INSTALL_DIR/data")"
SESSION_SECRET="$(ask_secret 'Session secret' "$(openssl rand -hex 24)")"
ADMIN_PATH="$(ask 'Obscure admin path segment' "x$(openssl rand -hex 3)")"
ADMIN_TOKEN="$(ask_secret 'Admin token' "$(openssl rand -hex 16)")"

BACKUP_ENABLED="$(ask 'Enable daily backup sync? (true/false)' 'false')"
BACKUP_IP=""; BACKUP_HOST=""; BACKUP_USER=""; BACKUP_PASSWORD=""; BACKUP_CRON="0 3 * * *"
if [[ "$BACKUP_ENABLED" == "true" ]]; then
  BACKUP_IP="$(ask 'Backup server IP')"
  BACKUP_HOST="$(ask 'Backup Host header (server_name)')"
  BACKUP_USER="$(ask 'Backup basic auth user' 'instance1')"
  BACKUP_PASSWORD="$(ask_secret 'Backup basic auth password')"
  BACKUP_CRON="$(ask 'Backup cron' '0 3 * * *')"
fi

OIDC_ENABLED="$(ask 'Enable Authelia OIDC? (true/false)' 'true')"
OIDC_ISSUER=""; OIDC_CLIENT_ID=""; OIDC_CLIENT_SECRET=""; OIDC_PUBLIC_CLIENT="true"
if [[ "$OIDC_ENABLED" == "true" ]]; then
  OIDC_ISSUER="$(ask 'OIDC issuer URL' 'https://auth.api.morad.uk')"
  OIDC_CLIENT_ID="$(ask 'OIDC client id' 'arktables')"
  OIDC_PUBLIC_CLIENT="$(ask 'Public client (PKCE, no secret)? (true/false)' 'true')"
  if [[ "$OIDC_PUBLIC_CLIENT" != "true" ]]; then
    OIDC_CLIENT_SECRET="$(ask_secret 'OIDC client secret')"
  fi
  BP="$BASE_PATH"
  [[ "$BP" == "/" ]] && BP=""
  echo
  echo "Add this redirect URI to Authelia:"
  echo "  ${PUBLIC_ORIGIN}${BP}/auth/callback"
  echo
fi

# Deploy sources: assume script run from repo root
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$INSTALL_DIR" "$CONFIG_DIR" "$DATA_DIR"
rsync -a --delete --exclude node_modules --exclude data --exclude .git --exclude backup-data "$REPO_ROOT/" "$INSTALL_DIR/"

id -u "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --home "$INSTALL_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
chown -R "$SERVICE_USER:$SERVICE_USER" "$INSTALL_DIR" "$DATA_DIR"

cat > "$CONFIG_DIR/config.env" <<EOF
PORT=$PORT
HOST=$HOST
BASE_PATH=$BASE_PATH
PUBLIC_ORIGIN=$PUBLIC_ORIGIN
DATA_DIR=$DATA_DIR
SESSION_SECRET=$SESSION_SECRET
ADMIN_PATH=$ADMIN_PATH
ADMIN_TOKEN=$ADMIN_TOKEN
OIDC_ENABLED=$OIDC_ENABLED
OIDC_ISSUER=$OIDC_ISSUER
OIDC_CLIENT_ID=$OIDC_CLIENT_ID
OIDC_CLIENT_SECRET=$OIDC_CLIENT_SECRET
OIDC_PUBLIC_CLIENT=$OIDC_PUBLIC_CLIENT
BACKUP_ENABLED=$BACKUP_ENABLED
BACKUP_IP=$BACKUP_IP
BACKUP_HOST=$BACKUP_HOST
BACKUP_USER=$BACKUP_USER
BACKUP_PASSWORD=$BACKUP_PASSWORD
BACKUP_CRON=$BACKUP_CRON
EOF
chmod 600 "$CONFIG_DIR/config.env"

echo "==> Building"
cd "$INSTALL_DIR"
sudo -u "$SERVICE_USER" npm install --omit=dev=false
sudo -u "$SERVICE_USER" npm run build
# better-sqlite3 needs production deps too
sudo -u "$SERVICE_USER" npm prune --omit=dev || true
# keep tsx? start uses compiled JS
sudo -u "$SERVICE_USER" npm install --omit=dev

write_nginx_server() {
  local domain="$1" cert="$2" key="$3" conf="$4"
  local bp="$BASE_PATH"
  [[ "$bp" == "/" ]] && bp=""
  local loc="${bp}/"
  [[ -z "$bp" ]] && loc="/"

  cat > "$conf" <<NGX
server {
    listen 80;
    server_name $domain;
$(if [[ -n "$cert" ]]; then
  echo "    return 301 https://\$host\$request_uri;"
else
  cat <<INNER
    location $loc {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
INNER
fi)
}

$(if [[ -n "$cert" ]]; then
cat <<TLS
server {
    listen 443 ssl http2;
    server_name $domain;
    ssl_certificate $cert;
    ssl_certificate_key $key;

    location $loc {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
TLS
fi)
NGX
}

case "$MODE" in
  http) ;;
  nginx-bundle|nginx-certbot-bundle)
    apt-get install -y nginx
    DOMAIN="$(ask 'Domain name')"
    CERT=""; KEY=""
    if [[ "$MODE" == "nginx-bundle" ]]; then
      CERT="$(ask 'TLS cert fullchain path')"
      KEY="$(ask 'TLS key path')"
    else
      apt-get install -y certbot python3-certbot-nginx
    fi
    write_nginx_server "$DOMAIN" "${CERT:-}" "${KEY:-}" "/etc/nginx/sites-available/arktable.conf"
    ln -sfn /etc/nginx/sites-available/arktable.conf /etc/nginx/sites-enabled/arktable.conf
    nginx -t
    systemctl reload nginx
    if [[ "$MODE" == "nginx-certbot-bundle" ]]; then
      certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$(ask 'Certbot email')" || true
    fi
    ;;
  nginx-integration|nginx-certbot-integration)
    DOMAIN="$(ask 'Domain / server_name to attach to')"
    SNIPPET="/etc/nginx/arktable-location.conf"
    bp="$BASE_PATH"
    [[ "$bp" == "/" ]] && bp=""
    loc="${bp:-}/"
    [[ -z "$bp" ]] && loc="/"
    cat > "$SNIPPET" <<NGX
location $loc {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
}
NGX
    echo "Include this in your server block for $DOMAIN:"
    echo "  include $SNIPPET;"
    CONF="$(ask 'Path to existing nginx server conf to append include into' '')"
    if [[ -n "$CONF" && -f "$CONF" ]]; then
      if ! grep -q "arktable-location.conf" "$CONF"; then
        sed -i "/server_name.*$DOMAIN/a\\    include $SNIPPET;" "$CONF" || \
          echo "    include $SNIPPET;" >> "$CONF"
      fi
      nginx -t && systemctl reload nginx
    fi
    if [[ "$MODE" == "nginx-certbot-integration" ]]; then
      apt-get install -y certbot python3-certbot-nginx
      certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$(ask 'Certbot email')" || true
    fi
    ;;
  *)
    echo "Unknown mode: $MODE"; exit 1 ;;
esac

cat > /etc/systemd/system/arktable.service <<EOF
[Unit]
Description=Arktable
After=network.target

[Service]
Type=simple
User=$SERVICE_USER
WorkingDirectory=$INSTALL_DIR
EnvironmentFile=$CONFIG_DIR/config.env
ExecStart=/usr/bin/node $INSTALL_DIR/dist/server/index.js
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now arktable.service

echo
echo "Done."
echo "  Config: $CONFIG_DIR/config.env  (edit BASE_PATH etc, then: systemctl restart arktable)"
echo "  Admin:  ${PUBLIC_ORIGIN}$([[ "$BASE_PATH" == "/" ]] && echo "" || echo "$BASE_PATH")/${ADMIN_PATH}?token=…"
echo "  Import: cd $INSTALL_DIR && sudo -u $SERVICE_USER npm run import -- /path/to/arktable-data"
