# Arktable install memo

Target: bare **Ubuntu 22.04**. Run everything as root (`sudo -i`) from a clone of this repo.

```bash
git clone <repo> && cd arktables
sudo ./scripts/install.sh <mode>
```

After install, import characters / users once (as the `arktable` user, from a path it can read):

```bash
sudo cp -a /path/to/arktable-data /tmp/arktable-data
sudo chown -R arktable:arktable /tmp/arktable-data
cd /opt/arktable && sudo -u arktable npm run import -- /tmp/arktable-data
```

Config lives in `/etc/arktable/config.env`. Edit + `systemctl restart arktable` to change port, `BASE_PATH`, OIDC, backup, etc.

---

## Modes (pick one)

| Mode | When to use |
|------|-------------|
| `http` | No nginx. App listens on a port you choose. |
| `nginx-bundle` | Fresh box, you already have TLS cert+key paths. Installs nginx + site conf. |
| `nginx-certbot-bundle` | Fresh box, no certs yet. Installs nginx + certbot and obtains certs. |
| `nginx-integration` | Nginx (+ certs) already present. Splices arktable into an existing `server_name`. |
| `nginx-certbot-integration` | Nginx present, certs missing. Integration + certbot. |

Shared prompts (all modes): listen port, bind host, **base path** (`/` or `/arktable`), public origin, data dir, session secret, obscure admin path/token, optional daily backup sync, optional Authelia OIDC.

Install prints the exact Authelia `redirect_uri` and full admin URL/token at the end. Shape:

`{PUBLIC_ORIGIN}{BASE_PATH}/auth/callback`  
(examples: `https://morad.uk/auth/callback`, `https://api.morad.uk/arktable/auth/callback`)

---

## Recommended: nlps (`morad.uk`) — first roll-out

Layout: inline locations inside `sites-available/morad.uk` (HTTPS vhost already proxies `/` → `:3000`, plus a secret 3x-ui path). Certs already exist.

```bash
sudo ./scripts/install.sh nginx-integration
# Domain / server_name: morad.uk
# Base path: /
# Port: 3000
# Public origin: https://morad.uk
# Nginx conf: /etc/nginx/sites-available/morad.uk   (or leave blank to auto-detect)
```

What the script does:

1. Deploys app to `/opt/arktable`, writes `/etc/arktable/config.env`, enables systemd `arktable`.
2. Writes `/etc/nginx/arktable-location.conf` (proxy to `127.0.0.1:3000`).
3. Replaces the HTTPS `location /` arktable block with `include arktable-location.conf;` — leaves ACME redirect, `gemma2.morad.uk`, and the 3x-ui secret path alone.
4. `nginx -t` + reload.

Dry-run against the dumped tree (no packages/systemd):

```bash
./scripts/install.sh nginx-integration --dry-run -y \
  --nginx-root nginx-tests/nlps \
  --out-dir /tmp/ark-out \
  --domain morad.uk \
  --base-path / \
  --port 3000 \
  --public-origin https://morad.uk \
  --nginx-conf nginx-tests/nlps/sites-available/morad.uk
```

---

## Corner case: mops (`api2v.morad.uk`)

Layout: modular `sites-locations/*.conf` included from the server block (`xray`, `arktable`, `panel`).

```bash
sudo ./scripts/install.sh nginx-integration
# Domain: api2v.morad.uk
# Base path: /
# Port: 3000
# Public origin: https://api2v.morad.uk
```

Script rewrites `sites-locations/arktable.conf` and keeps the existing `include sites-locations/arktable.conf;`. Sibling location files are untouched.

---

## Corner case: mskps (`api.morad.uk` + `/arktable`)

Layout: modular `site-confs/*.conf`. Old dump used heavy `sub_filter` path rewriting — **not needed** anymore (`BASE_PATH` is first-class in the app).

```bash
sudo ./scripts/install.sh nginx-integration
# Domain: api.morad.uk
# Base path: /arktable
# Port: 3000
# Public origin: https://api.morad.uk
```

Script writes a clean `site-confs/arktable.conf`:

- `location = /arktable` → 301 to `/arktable/`
- `location /arktable/` → `proxy_pass http://127.0.0.1:3000/;` (trailing slash strips the prefix)

No `sub_filter`. Update Authelia redirect to `https://api.morad.uk/arktable/auth/callback`.

---

## Fresh host with nginx + your own certs

```bash
sudo ./scripts/install.sh nginx-bundle
# Domain, fullchain path, privkey path, base path, port, public origin…
```

Creates `sites-available/arktable.conf` + enables it.

## Fresh host, let certbot obtain certs

```bash
sudo ./scripts/install.sh nginx-certbot-bundle
# Domain + email; certbot runs after the HTTP site is up
```

## Plain HTTP (no nginx)

```bash
sudo ./scripts/install.sh http
# Port e.g. 3000 — expose via firewall / tunnel yourself
```

---

## Backup server (separate, hidden host)

```bash
sudo ./scripts/install-backup.sh
```

Prompts: listen port, data dir, basic-auth user/pass, `server_name` clients will send as `Host`. If nginx is already installed, a small site conf is added.

On each table instance, enable sync in `/etc/arktable/config.env`:

```
BACKUP_ENABLED=true
BACKUP_IP=<backup-server-ip>
BACKUP_HOST=<server_name from backup install>
BACKUP_USER=...
BACKUP_PASSWORD=...
BACKUP_CRON=0 3 * * *
```

Instances call the **IP** with `Host: BACKUP_HOST` (works even if DNS is gone).

---

## Dry-run / fixtures

Replay install nginx edits against the dumped configs:

```bash
./scripts/dry-run-nginx-tests.sh
```

Covers: `nlps`, `mops`, `mskps`, `http`, `nginx-bundle`.

Useful flags on `install.sh`:

| Flag | Meaning |
|------|---------|
| `--dry-run` | Skip apt/npm/systemd; still write nginx under `--nginx-root` and config under `--out-dir` |
| `-y` / `--yes` | Non-interactive (CLI flags / `ARK_*` env / defaults) |
| `--nginx-root DIR` | Treat `DIR` as `/etc/nginx` |
| `--out-dir DIR` | Staging for dry-run `config.env` + unit file |
| `--domain`, `--base-path`, `--port`, `--public-origin`, `--nginx-conf`, … | Answers without prompts |

---

## After install checklist

1. `systemctl status arktable` — running.
2. `curl -I https://<your-host>/` (or `/arktable/`) — 200 from the app.
3. Authelia: redirect URI matches `PUBLIC_ORIGIN` + `BASE_PATH`.
4. Admin URL + token are printed in full at end of install (also in `config.env`).
5. Import data (see top).
6. Optional: turn on backup sync and confirm one nightly run.
