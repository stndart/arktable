#!/usr/bin/env bash
# Dry-run install.sh against nginx-tests/{nlps,mops,mskps} fixtures.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
INSTALL="$ROOT/scripts/install.sh"
FIXTURES="$ROOT/nginx-tests"
WORKDIR="${TMPDIR:-/tmp}/arktable-nginx-dry-$$"
mkdir -p "$WORKDIR"
trap 'rm -rf "$WORKDIR"' EXIT

BASH_BIN="${BASH_BIN:-}"
if [[ -z "$BASH_BIN" ]]; then
  if command -v bash >/dev/null 2>&1; then
    BASH_BIN="$(command -v bash)"
  else
    echo "bash required"; exit 1
  fi
fi

pass=0
fail=0

assert_file() {
  local f="$1"
  local msg="${2:-missing $1}"
  if [[ -f "$f" ]]; then
    echo "  OK  file $f"
  else
    echo "  FAIL $msg"
    fail=$((fail + 1))
    return 1
  fi
}

assert_grep() {
  local pat="$1"
  local f="$2"
  local msg="${3:-pattern not in $2}"
  if grep -qE "$pat" "$f"; then
    echo "  OK  grep /$pat/ $f"
  else
    echo "  FAIL $msg"
    echo "       file excerpt:"
    head -n 40 "$f" | sed 's/^/       /'
    fail=$((fail + 1))
    return 1
  fi
}

assert_not_grep() {
  local pat="$1"
  local f="$2"
  local msg="${3:-unexpected pattern in $2}"
  if grep -qE "$pat" "$f"; then
    echo "  FAIL $msg"
    fail=$((fail + 1))
    return 1
  else
    echo "  OK  absent /$pat/ $f"
  fi
}

run_case() {
  local name="$1"
  shift
  echo
  echo "======== $name ========"
  local before=$fail
  set +e
  "$@"
  local rc=$?
  set -e
  if [[ $rc -eq 0 && $fail -eq $before ]]; then
    echo "PASS $name"
    pass=$((pass + 1))
  else
    echo "FAIL $name (exit $rc, asserts failed: $((fail - before)))"
    [[ $fail -eq $before ]] && fail=$((fail + 1))
  fi
}

# --- nlps: inline locations, root path, primary roll-out ---
test_nlps() {
  local src="$FIXTURES/nlps"
  local root="$WORKDIR/nlps"
  local out="$WORKDIR/nlps-out"
  rm -rf "$root" "$out"
  cp -a "$src" "$root"

  "$BASH_BIN" "$INSTALL" nginx-integration --dry-run -y \
    --nginx-root "$root" \
    --out-dir "$out" \
    --domain morad.uk \
    --base-path / \
    --port 3000 \
    --public-origin https://morad.uk \
    --nginx-conf "$root/sites-available/morad.uk"

  assert_file "$root/arktable-location.conf"
  assert_grep 'location /' "$root/arktable-location.conf"
  assert_grep 'proxy_pass http://127\.0\.0\.1:3000' "$root/arktable-location.conf"
  assert_not_grep '^\s*sub_filter' "$root/arktable-location.conf"
  assert_grep 'include arktable-location\.conf' "$root/sites-available/morad.uk"
  # old inline location / proxy should be gone / replaced
  assert_not_grep 'proxy_pass http://127\.0\.0\.1:3000' "$root/sites-available/morad.uk"
  # secret 3x-ui path kept
  assert_grep 'location /iWSmndltojMsIof8l0/' "$root/sites-available/morad.uk"
  # sites-enabled copy synced
  assert_grep 'include arktable-location\.conf' "$root/sites-enabled/morad.uk"
}

# --- mops: sites-locations/*.conf includes ---
test_mops() {
  local src="$FIXTURES/mops"
  local root="$WORKDIR/mops"
  local out="$WORKDIR/mops-out"
  rm -rf "$root" "$out"
  cp -a "$src" "$root"

  "$BASH_BIN" "$INSTALL" nginx-integration --dry-run -y \
    --nginx-root "$root" \
    --out-dir "$out" \
    --domain api2v.morad.uk \
    --base-path / \
    --port 3000 \
    --public-origin https://api2v.morad.uk

  assert_file "$root/sites-locations/arktable.conf"
  assert_grep 'location /' "$root/sites-locations/arktable.conf"
  assert_grep 'proxy_pass http://127\.0\.0\.1:3000' "$root/sites-locations/arktable.conf"
  assert_not_grep '^\s*sub_filter' "$root/sites-locations/arktable.conf"
  assert_grep 'include sites-locations/arktable\.conf' "$root/sites-available/api2v.morad.uk"
  # sibling locations untouched
  assert_file "$root/sites-locations/panel.conf"
  assert_file "$root/sites-locations/xray.conf"
}

# --- mskps: site-confs + /arktable subpath (replace old sub_filter) ---
test_mskps() {
  local src="$FIXTURES/mskps/nginx"
  local root="$WORKDIR/mskps"
  local out="$WORKDIR/mskps-out"
  rm -rf "$root" "$out"
  cp -a "$src" "$root"

  "$BASH_BIN" "$INSTALL" nginx-integration --dry-run -y \
    --nginx-root "$root" \
    --out-dir "$out" \
    --domain api.morad.uk \
    --base-path /arktable \
    --port 3000 \
    --public-origin https://api.morad.uk

  assert_file "$root/site-confs/arktable.conf"
  assert_grep 'location /arktable/' "$root/site-confs/arktable.conf"
  assert_grep 'location = /arktable' "$root/site-confs/arktable.conf"
  assert_grep 'proxy_pass http://127\.0\.0\.1:3000/' "$root/site-confs/arktable.conf"
  assert_not_grep '^\s*sub_filter' "$root/site-confs/arktable.conf"
  assert_grep 'include site-confs/arktable\.conf' "$root/sites-available/api.morad.uk"
  # 3x-ui sibling kept
  assert_file "$root/site-confs/3x-ui.conf"
}

# --- http mode dry-run (no nginx edits) ---
test_http() {
  local out="$WORKDIR/http-out"
  rm -rf "$out"
  "$BASH_BIN" "$INSTALL" http --dry-run -y \
    --out-dir "$out" \
    --port 3000 \
    --base-path / \
    --public-origin http://127.0.0.1:3000
  assert_file "$out/etc-arktable/config.env"
  assert_grep '^PORT=3000' "$out/etc-arktable/config.env"
  assert_file "$out/arktable.service"
  assert_file "$out/dry-run-summary.txt"
}

# --- nginx-bundle dry-run ---
test_bundle() {
  local root="$WORKDIR/bundle-nginx"
  local out="$WORKDIR/bundle-out"
  rm -rf "$root" "$out"
  mkdir -p "$root/sites-available" "$root/sites-enabled"
  "$BASH_BIN" "$INSTALL" nginx-bundle --dry-run -y \
    --nginx-root "$root" \
    --out-dir "$out" \
    --domain tables.example.com \
    --cert /etc/ssl/fullchain.pem \
    --key /etc/ssl/privkey.pem \
    --base-path / \
    --port 3000 \
    --public-origin https://tables.example.com
  assert_file "$root/sites-available/arktable.conf"
  assert_grep 'server_name tables\.example\.com' "$root/sites-available/arktable.conf"
  assert_grep 'ssl_certificate /etc/ssl/fullchain\.pem' "$root/sites-available/arktable.conf"
  assert_file "$root/sites-enabled/arktable.conf"
}

run_case nlps test_nlps
run_case mops test_mops
run_case mskps test_mskps
run_case http test_http
run_case nginx-bundle test_bundle

echo
echo "======== results: $pass passed, $fail failed ========"
[[ "$fail" -eq 0 ]]
