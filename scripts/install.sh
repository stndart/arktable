#!/usr/bin/env bash
# Arktable Ubuntu 22.04 installer
# Modes: http | nginx-bundle | nginx-certbot-bundle | nginx-integration | nginx-certbot-integration
set -euo pipefail

MODE=""
DRY_RUN=0
NONINTERACTIVE=0
NGINX_ROOT="${NGINX_ROOT:-/etc/nginx}"
INSTALL_DIR="${INSTALL_DIR:-/opt/arktable}"
CONFIG_DIR="${CONFIG_DIR:-/etc/arktable}"
SERVICE_USER="${SERVICE_USER:-arktable}"
OUT_DIR="" # dry-run staging (defaults to a temp dir)

# Optional pre-set answers (CLI or env)
PORT="${ARK_PORT:-}"
HOST="${ARK_HOST:-}"
BASE_PATH="${ARK_BASE_PATH:-}"
PUBLIC_ORIGIN="${ARK_PUBLIC_ORIGIN:-}"
DATA_DIR="${ARK_DATA_DIR:-}"
SESSION_SECRET="${ARK_SESSION_SECRET:-}"
ADMIN_PATH="${ARK_ADMIN_PATH:-}"
ADMIN_TOKEN="${ARK_ADMIN_TOKEN:-}"
BACKUP_ENABLED="${ARK_BACKUP_ENABLED:-}"
BACKUP_IP="${ARK_BACKUP_IP:-}"
BACKUP_HOST="${ARK_BACKUP_HOST:-}"
BACKUP_USER="${ARK_BACKUP_USER:-}"
BACKUP_PASSWORD="${ARK_BACKUP_PASSWORD:-}"
BACKUP_CRON="${ARK_BACKUP_CRON:-}"
OIDC_ENABLED="${ARK_OIDC_ENABLED:-}"
OIDC_ISSUER="${ARK_OIDC_ISSUER:-}"
OIDC_CLIENT_ID="${ARK_OIDC_CLIENT_ID:-}"
OIDC_CLIENT_SECRET="${ARK_OIDC_CLIENT_SECRET:-}"
OIDC_PUBLIC_CLIENT="${ARK_OIDC_PUBLIC_CLIENT:-}"
DOMAIN="${ARK_DOMAIN:-}"
CERT="${ARK_CERT:-}"
KEY="${ARK_KEY:-}"
CERTBOT_EMAIL="${ARK_CERTBOT_EMAIL:-}"
NGINX_CONF_HINT="${ARK_NGINX_CONF:-}" # optional path to server conf

usage() {
  cat <<EOF
Usage: $0 [mode] [options]

Modes:
  http
  nginx-bundle
  nginx-certbot-bundle
  nginx-integration
  nginx-certbot-integration

Options:
  --dry-run              Skip apt/systemd/npm; only plan + write nginx under --nginx-root / --out-dir
  --nginx-root DIR       Nginx config root (default: /etc/nginx)
  --out-dir DIR          Dry-run output for config.env + generated snippets
  -y, --yes              Non-interactive (use flags/env/defaults)
  --port N               App listen port (default 3000)
  --host ADDR            Bind host (default 127.0.0.1)
  --base-path PATH       / or /arktable (default /)
  --public-origin URL    Public origin for OIDC / links
  --domain NAME          server_name to attach to
  --cert PATH            TLS fullchain (nginx-bundle)
  --key PATH             TLS privkey (nginx-bundle)
  --nginx-conf PATH      Existing server conf to edit (integration)
  -h, --help             This help

Env overrides use ARK_* names (ARK_PORT, ARK_DOMAIN, …).
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    http|nginx-bundle|nginx-certbot-bundle|nginx-integration|nginx-certbot-integration)
      MODE="$1"; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --nginx-root) NGINX_ROOT="$2"; shift 2 ;;
    --out-dir) OUT_DIR="$2"; shift 2 ;;
    -y|--yes) NONINTERACTIVE=1; shift ;;
    --port) PORT="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --base-path) BASE_PATH="$2"; shift 2 ;;
    --public-origin) PUBLIC_ORIGIN="$2"; shift 2 ;;
    --domain) DOMAIN="$2"; shift 2 ;;
    --cert) CERT="$2"; shift 2 ;;
    --key) KEY="$2"; shift 2 ;;
    --nginx-conf) NGINX_CONF_HINT="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown arg: $1"; usage; exit 1 ;;
  esac
done

ask() {
  local prompt="$1" default="${2:-}" var="${3:-}"
  local cur="" val
  if [[ -n "$var" ]]; then
    cur="${!var:-}"
  fi
  if [[ -n "$cur" ]]; then
    echo "$cur"
    return
  fi
  if [[ "$NONINTERACTIVE" -eq 1 ]]; then
    echo "$default"
    return
  fi
  if [[ -n "$default" ]]; then
    read -r -p "$prompt [$default]: " val || true
    echo "${val:-$default}"
  else
    read -r -p "$prompt: " val
    echo "$val"
  fi
}

ask_secret() {
  local prompt="$1" default="${2:-}" var="${3:-}"
  local cur="" val
  if [[ -n "$var" ]]; then
    cur="${!var:-}"
  fi
  if [[ -n "$cur" ]]; then
    echo "$cur"
    return
  fi
  if [[ "$NONINTERACTIVE" -eq 1 ]]; then
    echo "$default"
    return
  fi
  read -r -s -p "$prompt${default:+ [$default]}: " val || true
  echo
  echo "${val:-$default}"
}

log() { echo "==> $*"; }
dry() { echo "[dry-run] $*"; }

rand_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    # fallback for dry-run on hosts without openssl
    head -c "$(($1 * 2))" /dev/urandom 2>/dev/null | xxd -p | head -c "$(($1 * 2))" ||
      printf '%0*d' "$(($1 * 2))" "$$"
  fi
}

if [[ -z "$MODE" ]]; then
  if [[ "$NONINTERACTIVE" -eq 1 ]]; then
    MODE="http"
  else
    echo "Arktable install modes:"
    echo "  1) http"
    echo "  2) nginx-bundle"
    echo "  3) nginx-certbot-bundle"
    echo "  4) nginx-integration"
    echo "  5) nginx-certbot-integration"
    MODE="$(ask 'Choose mode (http/nginx-bundle/nginx-certbot-bundle/nginx-integration/nginx-certbot-integration)' 'http')"
  fi
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  OUT_DIR="${OUT_DIR:-$(mktemp -d -t arktable-dry-XXXXXX 2>/dev/null || mktemp -d)}"
  CONFIG_DIR="$OUT_DIR/etc-arktable"
  INSTALL_DIR="$OUT_DIR/opt-arktable"
  log "DRY-RUN mode — staging under $OUT_DIR"
  log "Nginx root: $NGINX_ROOT"
fi

log "Installing Arktable ($MODE)"

# --- packages / node (skipped in dry-run) ---
if [[ "$DRY_RUN" -eq 0 ]]; then
  if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
    log "Installing Node.js 22"
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  fi
  apt-get update -y
  apt-get install -y build-essential python3 git rsync
fi

PORT="$(ask 'Listen port' '3000' PORT)"
HOST="$(ask 'Bind host' '127.0.0.1' HOST)"
BASE_PATH="$(ask 'Base path (/ or /arktable)' '/' BASE_PATH)"
# normalize base path
[[ "$BASE_PATH" != "/" ]] && BASE_PATH="/${BASE_PATH#/}" && BASE_PATH="${BASE_PATH%/}"
PUBLIC_ORIGIN="$(ask 'Public origin (https://example.com)' "http://127.0.0.1:$PORT" PUBLIC_ORIGIN)"
DATA_DIR="$(ask 'Data directory' "$INSTALL_DIR/data" DATA_DIR)"
SESSION_SECRET="$(ask_secret 'Session secret' "$(rand_hex 24)" SESSION_SECRET)"
ADMIN_PATH="$(ask 'Obscure admin path segment' "x$(rand_hex 3)" ADMIN_PATH)"
ADMIN_TOKEN="$(ask_secret 'Admin token' "$(rand_hex 16)" ADMIN_TOKEN)"

BACKUP_ENABLED="$(ask 'Enable daily backup sync? (true/false)' 'false' BACKUP_ENABLED)"
BACKUP_IP="${BACKUP_IP:-}"; BACKUP_HOST="${BACKUP_HOST:-}"; BACKUP_USER="${BACKUP_USER:-}"; BACKUP_PASSWORD="${BACKUP_PASSWORD:-}"
BACKUP_CRON="${BACKUP_CRON:-0 3 * * *}"
if [[ "$BACKUP_ENABLED" == "true" ]]; then
  BACKUP_IP="$(ask 'Backup server IP' '' BACKUP_IP)"
  BACKUP_HOST="$(ask 'Backup Host header (server_name)' '' BACKUP_HOST)"
  BACKUP_USER="$(ask 'Backup basic auth user' 'instance1' BACKUP_USER)"
  BACKUP_PASSWORD="$(ask_secret 'Backup basic auth password' "$(rand_hex 12)" BACKUP_PASSWORD)"
  BACKUP_CRON="$(ask 'Backup cron' '0 3 * * *' BACKUP_CRON)"
fi

OIDC_ENABLED="$(ask 'Enable Authelia OIDC? (true/false)' 'true' OIDC_ENABLED)"
OIDC_ISSUER="${OIDC_ISSUER:-}"; OIDC_CLIENT_ID="${OIDC_CLIENT_ID:-}"; OIDC_CLIENT_SECRET="${OIDC_CLIENT_SECRET:-}"
OIDC_PUBLIC_CLIENT="${OIDC_PUBLIC_CLIENT:-true}"
if [[ "$OIDC_ENABLED" == "true" ]]; then
  OIDC_ISSUER="$(ask 'OIDC issuer URL' 'https://auth.api.morad.uk' OIDC_ISSUER)"
  OIDC_CLIENT_ID="$(ask 'OIDC client id' 'arktables' OIDC_CLIENT_ID)"
  OIDC_PUBLIC_CLIENT="$(ask 'Public client (PKCE, no secret)? (true/false)' 'true' OIDC_PUBLIC_CLIENT)"
  if [[ "$OIDC_PUBLIC_CLIENT" != "true" ]]; then
    OIDC_CLIENT_SECRET="$(ask_secret 'OIDC client secret' '' OIDC_CLIENT_SECRET)"
  fi
  BP="$BASE_PATH"
  [[ "$BP" == "/" ]] && BP=""
  echo
  echo "Add this redirect URI to Authelia:"
  echo "  ${PUBLIC_ORIGIN}${BP}/auth/callback"
  echo
fi

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$INSTALL_DIR" "$CONFIG_DIR" "$DATA_DIR"

if [[ "$DRY_RUN" -eq 0 ]]; then
  rsync -a --delete --exclude node_modules --exclude data --exclude .git --exclude backup-data --exclude nginx-tests \
    "$REPO_ROOT/" "$INSTALL_DIR/"
  id -u "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --home "$INSTALL_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
  chown -R "$SERVICE_USER:$SERVICE_USER" "$INSTALL_DIR" "$DATA_DIR"
else
  dry "Would rsync repo → $INSTALL_DIR and create user $SERVICE_USER"
fi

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
chmod 600 "$CONFIG_DIR/config.env" 2>/dev/null || true
log "Wrote $CONFIG_DIR/config.env"

if [[ "$DRY_RUN" -eq 0 ]]; then
  log "Building"
  cd "$INSTALL_DIR"
  sudo -u "$SERVICE_USER" npm install --omit=dev=false
  sudo -u "$SERVICE_USER" npm run build
  sudo -u "$SERVICE_USER" npm prune --omit=dev || true
  sudo -u "$SERVICE_USER" npm install --omit=dev
else
  dry "Would npm install + build under $INSTALL_DIR"
fi

# ---------- nginx helpers ----------

location_path() {
  if [[ "$BASE_PATH" == "/" ]]; then
    echo "/"
  else
    echo "${BASE_PATH}/"
  fi
}

# proxy_pass target: strip prefix when BASE_PATH != /
proxy_pass_url() {
  if [[ "$BASE_PATH" == "/" ]]; then
    echo "http://127.0.0.1:${PORT}"
  else
    # trailing slash on proxy_pass strips the location prefix
    echo "http://127.0.0.1:${PORT}/"
  fi
}

write_location_snippet() {
  local dest="$1"
  local loc pp
  loc="$(location_path)"
  pp="$(proxy_pass_url)"
  mkdir -p "$(dirname "$dest")"
  cat > "$dest" <<NGX
# Managed by arktable install.sh — BASE_PATH=$BASE_PATH → :$PORT
# App owns path prefix; no nginx body rewriting needed.
location $loc {
    proxy_pass $pp;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
}
NGX
  # bare /arktable → /arktable/ redirect when using a subpath
  if [[ "$BASE_PATH" != "/" ]]; then
    local tmp
    tmp="$(mktemp)"
    cat > "$tmp" <<NGX
# Managed by arktable install.sh
location = $BASE_PATH {
    return 301 $BASE_PATH/;
}

NGX
    cat "$dest" >> "$tmp"
    mv "$tmp" "$dest"
  fi
  log "Wrote location snippet: $dest"
}

write_nginx_server() {
  local domain="$1" cert="$2" key="$3" conf="$4"
  local loc pp
  loc="$(location_path)"
  pp="$(proxy_pass_url)"
  mkdir -p "$(dirname "$conf")"
  cat > "$conf" <<NGX
server {
    listen 80;
    server_name $domain;
$(if [[ -n "$cert" ]]; then
  echo "    return 301 https://\$host\$request_uri;"
else
  cat <<INNER
    location $loc {
        proxy_pass $pp;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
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
        proxy_pass $pp;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
TLS
fi)
NGX
  log "Wrote server conf: $conf"
}

# Find server conf files mentioning DOMAIN under NGINX_ROOT
find_server_confs() {
  local domain="$1"
  local d f
  for d in \
    "$NGINX_ROOT/sites-enabled" \
    "$NGINX_ROOT/sites-available" \
    "$NGINX_ROOT/conf.d"
  do
    [[ -d "$d" ]] || continue
    for f in "$d"/*; do
      [[ -f "$f" ]] || continue
      # Match domain as a whole server_name token (not a suffix of another name).
      if grep -Eq "server_name[^;]*[[:space:]]$domain(;|[[:space:]])" "$f" \
        || grep -Eq "server_name[[:space:]]+$domain(;|[[:space:]])" "$f"; then
        echo "$f"
      fi
    done
  done | awk 'NF' | sort -u
}

# Detect modular include dirs used by existing setups
detect_location_dir() {
  if [[ -d "$NGINX_ROOT/sites-locations" ]]; then
    echo "sites-locations"
  elif [[ -d "$NGINX_ROOT/site-confs" ]]; then
    echo "site-confs"
  else
    echo ""
  fi
}

# Ensure `include <relpath>;` appears inside the HTTPS (or only) server block for DOMAIN
ensure_include_in_conf() {
  local conf="$1" include_rel="$2" domain="$3"
  if grep -qF "$include_rel" "$conf"; then
    log "Include already present in $conf"
    return 0
  fi

  # Prefer inserting into the listen 443 server block that matches domain.
  # Fallback: append before the last closing brace of a matching server_name block.
  local python_bin=""
  for c in python3 python; do
    command -v "$c" >/dev/null 2>&1 && { python_bin="$c"; break; }
  done
  if [[ -z "$python_bin" ]]; then
    echo "    include $include_rel;" >> "$conf"
    log "Appended include to $conf (no python; naive)"
    return 0
  fi

  "$python_bin" - "$conf" "$include_rel" "$domain" <<'PY'
import re, sys
path, inc, domain = sys.argv[1], sys.argv[2], sys.argv[3]
text = open(path, encoding="utf-8", errors="replace").read()
if inc in text:
    sys.exit(0)

# Split into server { ... } blocks (brace-aware enough for typical nginx)
blocks = []
i = 0
while True:
    m = re.search(r'\bserver\s*\{', text[i:])
    if not m:
        break
    start = i + m.start()
    j = i + m.end()
    depth = 1
    while j < len(text) and depth:
        if text[j] == '{': depth += 1
        elif text[j] == '}': depth -= 1
        j += 1
    blocks.append((start, j, text[start:j]))
    i = j

def server_names(block):
    names = []
    for m in re.finditer(r'server_name\s+([^;]+);', block):
        for tok in m.group(1).split():
            names.append(tok.strip())
    return names

def matches(block):
    return domain in server_names(block)

cands = [(s,e,b) for s,e,b in blocks if matches(b)]
if not cands:
    # last resort append
    open(path, "a", encoding="utf-8").write(f"\n# arktable\n# include {inc};\n")
    print(f"WARN: no server_name {domain} in {path}; left a comment hint", file=sys.stderr)
    sys.exit(0)

# Prefer 443 / ssl block; demote HTTP ACME redirect blocks
def score(b):
    sc = 0
    if re.search(r'listen\s+[^;]*443', b): sc += 10
    if re.search(r'listen\s+[^;]*ssl', b): sc += 5
    if re.search(r'listen\s+80\b', b) and 'return 301' in b: sc -= 5
    return sc

cands.sort(key=lambda t: score(t[2]), reverse=True)
s, e, b = cands[0]
# insert include just after opening brace / server_name line
insert = f"\n    include {inc};"
# after last server_name line inside block if possible
m = list(re.finditer(r'server_name[^;]+;', b))
if m:
    pos = m[-1].end()
    new_b = b[:pos] + insert + b[pos:]
else:
    # after first {
    pos = b.find('{') + 1
    new_b = b[:pos] + insert + b[pos:]

new_text = text[:s] + new_b + text[e:]
open(path, "w", encoding="utf-8", newline="\n").write(new_text)
print(f"Inserted include {inc} into {path}")
PY
}

# Replace an existing inline location block for our path (nlps-style) with a managed include,
# or rewrite the proxy_pass target in place if we already own location /.
integrate_inline_location() {
  local conf="$1"
  local loc snippet_abs include_rel
  loc="$(location_path)"
  snippet_abs="$NGINX_ROOT/arktable-location.conf"
  include_rel="arktable-location.conf"
  # Prefer absolute-style include from nginx root
  write_location_snippet "$snippet_abs"

  # If conf already has `include …arktable…`, done after writing snippet
  if grep -qE 'include[[:space:]].*arktable' "$conf"; then
    log "Server conf already includes an arktable snippet"
    return 0
  fi

  # If there is an existing location for our path, replace the whole location {…} with include
  local python_bin=""
  for c in python3 python; do
    command -v "$c" >/dev/null 2>&1 && { python_bin="$c"; break; }
  done
  if [[ -z "$python_bin" ]]; then
    ensure_include_in_conf "$conf" "$include_rel" "$DOMAIN"
    return 0
  fi

  # Encode values that look like absolute Unix paths so Git-Bash/MSYS cannot
# rewrite them (e.g. "/" → "G:/Program Files/Git/") before Python sees them.
b64() { printf '%s' "$1" | base64 | tr -d '\n\r'; }

ARK_PY_LOC_B64="$(b64 "$loc")" ARK_PY_INC_B64="$(b64 "$include_rel")" ARK_PY_DOMAIN_B64="$(b64 "$DOMAIN")" \
  "$python_bin" - "$conf" <<'PY'
import base64, os, re, sys

def b64d(name):
    return base64.b64decode(os.environ[name]).decode()

path = sys.argv[1]
loc = b64d("ARK_PY_LOC_B64")
inc = b64d("ARK_PY_INC_B64")
domain = b64d("ARK_PY_DOMAIN_B64")
text = open(path, encoding="utf-8", errors="replace").read()

# Find matching server blocks
blocks = []
i = 0
while True:
    m = re.search(r'\bserver\s*\{', text[i:])
    if not m:
        break
    start = i + m.start()
    j = i + m.end()
    depth = 1
    while j < len(text) and depth:
        if text[j] == '{': depth += 1
        elif text[j] == '}': depth -= 1
        j += 1
    blocks.append((start, j, text[start:j]))
    i = j

def server_names(block):
    names = []
    for m in re.finditer(r'server_name\s+([^;]+);', block):
        for tok in m.group(1).split():
            names.append(tok.strip())
    return names

def matches(block):
    return domain in server_names(block)

def score(b):
    sc = 0
    if re.search(r'listen\s+[^;]*443', b): sc += 10
    if re.search(r'listen\s+[^;]*ssl', b): sc += 5
    if re.search(r'listen\s+80\b', b) and 'return 301' in b: sc -= 5
    return sc

cands = [(s,e,b) for s,e,b in blocks if matches(b)]
if not cands:
    print(f"ERROR: no server_name {domain}", file=sys.stderr)
    sys.exit(1)
cands.sort(key=lambda t: score(t[2]), reverse=True)
s, e, b = cands[0]

def find_loc_spans(block, location_path):
    spans = []
    for m in re.finditer(r'(?P<indent>[ \t]*)location\s+(?P<head>[^{]+)\{', block):
        head = m.group('head').strip()
        parts = head.split()
        path_tok = parts[-1] if parts else ''
        want = {location_path, location_path.rstrip('/') or '/'}
        if location_path != '/' and not location_path.endswith('/'):
            want.add(location_path + '/')
        if path_tok not in want and path_tok.lstrip('= ') not in want:
            if not (path_tok.startswith('=') and path_tok[1:].strip() in want):
                continue
        j = m.end() - 1
        depth = 0
        k = j
        while k < len(block):
            if block[k] == '{': depth += 1
            elif block[k] == '}':
                depth -= 1
                if depth == 0:
                    spans.append((m.start(), k + 1, m.group('indent')))
                    break
            k += 1
    return spans

spans = find_loc_spans(b, loc)
replacement = f"    include {inc};\n"
if spans:
    new_b = b
    for start, end, indent in sorted(spans, reverse=True):
        new_b = new_b[:start] + (indent + f"include {inc};\n") + new_b[end:]
    seen = False
    lines = []
    for line in new_b.splitlines(True):
        if f"include {inc}" in line:
            if seen:
                continue
            seen = True
        lines.append(line)
    new_b = ''.join(lines)
else:
    m = list(re.finditer(r'server_name[^;]+;', b))
    if m:
        pos = m[-1].end()
        new_b = b[:pos] + "\n" + replacement + b[pos:]
    else:
        pos = b.find('{') + 1
        new_b = b[:pos] + "\n" + replacement + b[pos:]

new_text = text[:s] + new_b + text[e:]
open(path, "w", encoding="utf-8", newline="\n").write(new_text)
print(f"Updated {path} to include {inc} (replaced {len(spans)} location block(s), loc={loc!r})")
PY
}

nginx_test_and_reload() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    dry "Would run: nginx -t && systemctl reload nginx"
    return 0
  fi
  nginx -t
  systemctl reload nginx
}

do_nginx_bundle() {
  local with_certbot="$1"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    apt-get install -y nginx
  else
    dry "Would apt-get install nginx"
  fi
  DOMAIN="$(ask 'Domain name' '' DOMAIN)"
  CERT="${CERT:-}"; KEY="${KEY:-}"
  if [[ "$with_certbot" -eq 0 ]]; then
    CERT="$(ask 'TLS cert fullchain path' '' CERT)"
    KEY="$(ask 'TLS key path' '' KEY)"
  else
    if [[ "$DRY_RUN" -eq 0 ]]; then
      apt-get install -y certbot python3-certbot-nginx
    else
      dry "Would apt-get install certbot python3-certbot-nginx"
    fi
  fi
  local conf="$NGINX_ROOT/sites-available/arktable.conf"
  write_nginx_server "$DOMAIN" "${CERT:-}" "${KEY:-}" "$conf"
  mkdir -p "$NGINX_ROOT/sites-enabled"
  ln -sfn "$conf" "$NGINX_ROOT/sites-enabled/arktable.conf" 2>/dev/null || \
    cp -f "$conf" "$NGINX_ROOT/sites-enabled/arktable.conf"
  nginx_test_and_reload
  if [[ "$with_certbot" -eq 1 ]]; then
    CERTBOT_EMAIL="$(ask 'Certbot email' '' CERTBOT_EMAIL)"
    if [[ "$DRY_RUN" -eq 0 ]]; then
      certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$CERTBOT_EMAIL" || true
    else
      dry "Would certbot --nginx -d $DOMAIN -m $CERTBOT_EMAIL"
    fi
  fi
}

do_nginx_integration() {
  local with_certbot="$1"
  DOMAIN="$(ask 'Domain / server_name to attach to' '' DOMAIN)"

  local loc_dir snippet include_rel confs conf
  loc_dir="$(detect_location_dir)"

  if [[ -n "$loc_dir" ]]; then
    # mops (sites-locations) or mskps (site-confs)
    snippet="$NGINX_ROOT/$loc_dir/arktable.conf"
    include_rel="$loc_dir/arktable.conf"
    write_location_snippet "$snippet"

    if [[ -n "$NGINX_CONF_HINT" ]]; then
      confs="$NGINX_CONF_HINT"
    else
      confs="$(find_server_confs "$DOMAIN")"
    fi
    if [[ -z "$confs" ]]; then
      echo "ERROR: no nginx server conf found for server_name $DOMAIN under $NGINX_ROOT"
      echo "Pass --nginx-conf PATH or set ARK_NGINX_CONF"
      exit 1
    fi
    while IFS= read -r conf; do
      [[ -z "$conf" ]] && continue
      # Prefer editing sites-available when both exist as copies
      ensure_include_in_conf "$conf" "$include_rel" "$DOMAIN"
    done <<< "$confs"
  else
    # nlps-style: inline locations in server block
    if [[ -n "$NGINX_CONF_HINT" ]]; then
      conf="$NGINX_CONF_HINT"
    else
      conf="$(find_server_confs "$DOMAIN" | head -n1 || true)"
    fi
    if [[ -z "$conf" || ! -f "$conf" ]]; then
      echo "ERROR: no nginx server conf found for server_name $DOMAIN under $NGINX_ROOT"
      echo "Pass --nginx-conf PATH"
      exit 1
    fi
    # Prefer sites-available sibling if we matched sites-enabled copy
    local avail
    avail="$NGINX_ROOT/sites-available/$(basename "$conf")"
    if [[ -f "$avail" ]]; then
      conf="$avail"
    fi
    integrate_inline_location "$conf"
    # Keep sites-enabled in sync when dumps are plain copies (not symlinks)
    local enab
    enab="$NGINX_ROOT/sites-enabled/$(basename "$conf")"
    if [[ -f "$enab" && ! -L "$enab" ]]; then
      cp -f "$conf" "$enab"
      log "Synced copy → $enab"
    fi
  fi

  nginx_test_and_reload

  if [[ "$with_certbot" -eq 1 ]]; then
    if [[ "$DRY_RUN" -eq 0 ]]; then
      apt-get install -y certbot python3-certbot-nginx
      CERTBOT_EMAIL="$(ask 'Certbot email' '' CERTBOT_EMAIL)"
      certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$CERTBOT_EMAIL" || true
    else
      dry "Would install certbot and obtain cert for $DOMAIN"
    fi
  fi
}

case "$MODE" in
  http) ;;
  nginx-bundle) do_nginx_bundle 0 ;;
  nginx-certbot-bundle) do_nginx_bundle 1 ;;
  nginx-integration) do_nginx_integration 0 ;;
  nginx-certbot-integration) do_nginx_integration 1 ;;
  *) echo "Unknown mode: $MODE"; exit 1 ;;
esac

if [[ "$DRY_RUN" -eq 0 ]]; then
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
else
  mkdir -p "$OUT_DIR"
  cat > "$OUT_DIR/arktable.service" <<EOF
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
  dry "Would install systemd unit arktable.service"
  # Record a summary for tests
  {
    echo "mode=$MODE"
    echo "nginx_root=$NGINX_ROOT"
    echo "domain=${DOMAIN:-}"
    echo "base_path=$BASE_PATH"
    echo "port=$PORT"
    echo "public_origin=$PUBLIC_ORIGIN"
    echo "location_dir=$(detect_location_dir)"
  } > "$OUT_DIR/dry-run-summary.txt"
  log "Dry-run summary: $OUT_DIR/dry-run-summary.txt"
fi

echo
echo "Done${DRY_RUN:+ (dry-run)}."
echo "  Config: $CONFIG_DIR/config.env  (edit BASE_PATH etc, then: systemctl restart arktable)"
BP_DISP=""; [[ "$BASE_PATH" != "/" ]] && BP_DISP="$BASE_PATH"
echo "  Admin:  ${PUBLIC_ORIGIN}${BP_DISP}/${ADMIN_PATH}?token=…"
if [[ "$DRY_RUN" -eq 0 ]]; then
  echo "  Import: cd $INSTALL_DIR && sudo -u $SERVICE_USER npm run import -- /path/to/arktable-data"
else
  echo "  Staging: $OUT_DIR"
fi
