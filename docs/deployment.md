# Deployment

ManufacturingOS is a zero-dependency Node.js monorepo (npm workspaces).
The API serves the web UI and persists to a single JSON file, so a
deployment is one process — or one container.

## Option 1: npm (no Docker)

```bash
cd manufacturing-mes
npm install --workspaces --ignore-scripts   # links local packages only
cp .env.example .env                         # optional
npm start                                    # http://localhost:4000
```

`npm start` runs `node apps/api/src/server.js` (`package.json` →
`scripts.start`). Change the port with `PORT=8080 npm start`.
`npm test` runs the API test suite.

## Option 2: Docker

```bash
docker build -t manufacturing-mes .
docker run -d --name manufacturing-mes \
  -p 4000:4000 -v mes-data:/app/data \
  -e NODE_ENV=production manufacturing-mes
```

The image is based on `node:20-alpine`, runs as the non-root `node` user,
and exposes port 4000.

## Option 3: Docker Compose (recommended)

```bash
cp .env.example .env
docker compose up -d --build
```

One `api` service: host port `${PORT:-4000}` mapped to container port
4000, `NODE_ENV=production`, data persisted in the named volume
`mes-data` at `/app/data`, `restart: unless-stopped`. To use a host
bind mount instead of the named volume, replace the volume line with
`./data:/app/data` (see comments in `docker-compose.yml`).

## Environment variables

| Variable | Default | Required | Description |
| --- | --- | --- | --- |
| `PORT` | `4000` | No | Port the API listens on. |
| `NODE_ENV` | — | No | Set to `production` in deployments. |
| `MES_DB_FILE` | `data/db.json` | No | Override the JSON store path. |
| `SEED_ON_START` | unset (off) | No | Set to `true` to seed demo data on first boot when the store is empty. Leave unset for a blank start. |

See `.env.example`. All four are read by `apps/api/src/server.js`:
`MES_DB_FILE` overrides the store path (`resolveDbFile`). Seeding only
happens when `SEED_ON_START=true` and the store file is absent (or
empty); by default a fresh store starts empty. The server also
shuts down gracefully on SIGTERM/SIGINT, and exposes an unauthenticated
`GET /health` for liveness checks.

## Data persistence

Single-process JSON store: every write is persisted atomically to
`data/db.json` (temp file + rename). There is no separate database
server. Back up `data/db.json` regularly:

```bash
./scripts/backup.sh   # writes backups/mes-backup-<timestamp>.tar.gz
```

Restore by extracting a backup over `data/db.json` while the service is
stopped. When running under Compose with the named volume, copy the
file out of the volume first (`docker cp`) or switch to the bind mount
above. **Do not run multiple instances** — the JSON store is not
concurrent-safe.

## Production checklist

- [ ] Reverse proxy with HTTPS in front of the container (e.g. Caddy,
      nginx, Traefik) — the API serves plain HTTP.
- [ ] Set `PORT` / `NODE_ENV=production` (see `.env.example`).
- [ ] Mount a persistent volume for `/app/data` and take scheduled
      backups with `scripts/backup.sh`; test a restore.
- [x] Monitor liveness via `GET /health` (returns `{ status: 'ok' }`).
- [ ] Keep demo/seed data out of production: leave `SEED_ON_START`
      unset (seeding is off by default), then create real orgs/users.
- [ ] Run behind the proxy with `restart: unless-stopped`; check
      `docker compose logs api` after deploys.

## Scaling note

This build intentionally targets a single process with a JSON store.
To scale horizontally, migrate to PostgreSQL: `database/schema.md`
maps every collection 1:1 to tables (collections → table names, key
fields, `orgId`/`siteId` tenancy columns, and stock balances derived
from the immutable `stock_movements` ledger). The in-memory store in
`apps/api/src/store.js` is the single place that knows about
`data/db.json`, so a store swap does not need to touch services or
routes.
