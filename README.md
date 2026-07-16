# Arktable

Character grid for an Arknights-style guessing game. Rewrite of the old Node/Express JSON-file app.

## Quick start

```bash
cp .env.example .env
npm install
npm run dev          # API on :3000
npm run dev:web      # Vite UI on :5177 (proxies API)
# or production-ish:
npm run build && npm start
```

Import an `arktable-data` checkout (characters, PNGs, users, profiles):

```bash
./scripts/import.sh /path/to/arktable-data
# or
npm run import -- --git git@github.com:stndart/arktable-data.git
```

## Base path

Set `BASE_PATH=/` or `BASE_PATH=/arktable` in `.env` / `/etc/arktable/config.env` and restart. The app mounts routes and injects `window.__ARK_BASE__` — no nginx JS rewriting.

Also set `PUBLIC_ORIGIN` to the public URL (used for OIDC redirect).

## Auth

- Email + password (scrypt; legacy SHA-256 hashes from import upgrade on login)
- Optional Authelia OIDC (public client + PKCE). See [docs/authelia-client.example.yml](docs/authelia-client.example.yml).

Redirect URI: `{PUBLIC_ORIGIN}{BASE_PATH}/auth/callback`

## Admin

`{BASE_PATH}/{ADMIN_PATH}?token={ADMIN_TOKEN}`

## Install (Ubuntu 22.04)

See **[docs/install.md](docs/install.md)** for all modes (http, nginx-bundle, certbot, integration) and the nlps / mops / mskps nginx layouts.

```bash
sudo ./scripts/install.sh nginx-integration   # typical: existing nginx + certs
# modes: http | nginx-bundle | nginx-certbot-bundle | nginx-integration | nginx-certbot-integration
sudo ./scripts/install-backup.sh              # hidden backup host

# dry-run against dumped nginx trees:
./scripts/dry-run-nginx-tests.sh
```

## Backup sync

Instance env: `BACKUP_ENABLED=true`, `BACKUP_IP`, `BACKUP_HOST`, `BACKUP_USER`, `BACKUP_PASSWORD`. Daily cron pushes/pulls a zip of SQLite + character PNGs.

## Old app

Reference only: [`arktable/`](arktable/).
