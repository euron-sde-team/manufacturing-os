<p align="center">
  <img src="docs/assets/banner.svg" alt="ManufacturingOS: multi-tenant manufacturing execution system, plan → MRP → work order → shop floor → quality → costing on one enforced path" width="100%">
</p>

<p align="center">
  <img alt="Open source" src="https://img.shields.io/badge/open_source-%E2%9D%A4-818cf8?style=flat">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat"></a>
  <img alt="Node.js 18" src="https://img.shields.io/badge/Node.js-18-339933?style=flat&logo=nodedotjs&logoColor=white">
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-34d399?style=flat">
  <img alt="Tests" src="https://img.shields.io/badge/tests-41%20passing-34d399?style=flat">
</p>

<p align="center">
  <a href="https://github.com/euron-sde-team/manufacturing-os/stargazers"><img alt="Star this repo" src="https://img.shields.io/github/stars/euron-sde-team/manufacturing-os?style=social&label=Star%20this%20repo"></a>
  <a href="https://github.com/euron-sde-team/manufacturing-os/fork"><img alt="Fork" src="https://img.shields.io/github/forks/euron-sde-team/manufacturing-os?style=social&label=Fork"></a>
  <a href="https://github.com/euron-sde-team/manufacturing-os/watchers"><img alt="Watch" src="https://img.shields.io/github/watchers/euron-sde-team/manufacturing-os?style=social&label=Watch"></a>
  <br>
  <a href="https://github.com/euron-sde-team/manufacturing-os/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/euron-sde-team/manufacturing-os?style=flat&color=818cf8"></a>
  <a href="https://github.com/euron-sde-team/manufacturing-os/pulls"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-34d399?style=flat"></a>
  <a href="https://github.com/euron-sde-team/manufacturing-os/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/euron-sde-team/manufacturing-os?style=flat&color=8b95a8"></a>
  <img alt="Runs locally with no external services" src="https://img.shields.io/badge/runs_locally-no_external_services_needed-0b0d1a?style=flat">
  <br>
  <a href="#built-by-the-team-behind-euron"><img alt="Built by the team behind Euron" src="https://img.shields.io/badge/built_by-Euron-4f46e5?style=flat"></a>
  <a href="https://euron.one/code-agent"><img alt="Built with Euron Code" src="https://img.shields.io/badge/built_with-Euron_Code-4f46e5?style=flat"></a>
</p>

<p align="center">
  <b><a href="#-quickstart">Quickstart</a></b> ·
  <b><a href="#-architecture">Architecture</a></b> ·
  <b><a href="#-explore-the-repository">Explore the repo</a></b> ·
  <b><a href="#-api">API</a></b> ·
  <b><a href="#-security-model">Security</a></b> ·
  <b><a href="#-testing">Testing</a></b> ·
  <b><a href="#-documentation">Docs</a></b>
</p>

**ManufacturingOS** is an open-source, MIT-licensed, multi-tenant Manufacturing
Execution System (MES). It covers the whole production loop in one
zero-dependency Node process:

plan → MRP → work order → reserve / release → execute → inspect → cost → close.

- **One enforced path.** A work order cannot be released while its material
  prerequisites are unsatisfied, unless an explicitly authorised exception
  (`override: true`) is recorded. No silent skips.
- **Revisions never change history.** Work orders pin the exact released BOM
  and routing revision at creation; a released BOM is immutable. Later
  revisions never rewrite an existing work order.
- **Stock is a ledger, not a field.** Balances are derived from immutable
  `stockMovements`: receive, reserve, issue, adjust, transfer, cycle count.
  There is no endpoint that edits a quantity.
- **Tenancy enforced in code.** Org isolation (`scopeOrg`) and site
  authorisation (`assertSiteAccess`) on every service. The Super Admin is
  platform-only and never sees production records.

> [!IMPORTANT]
> This is a self-hosted, single-process system with a file-backed store,
> designed for local and demo use. See [Known limitations](#known-limitations)
> before putting it on real production traffic.

<h3 align="center">Built by the team behind Euron</h3>

<p align="center">ManufacturingOS comes from the people who build these platforms. If you like how this repository is built, come and see what we build with it.</p>

<p align="center">
  <a href="https://euron.one"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/euron-dark.svg"><img src="docs/assets/brand/euron-light.svg" alt="Euron: learn the latest technologies from industry experts. Visit euron.one" width="31%"></picture></a>
  <a href="https://euronsystems.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/euron-systems-dark.svg"><img src="docs/assets/brand/euron-systems-light.svg" alt="Euron Systems: the SaaS platform for educators and creators. Visit euronsystems.com" width="31%"></picture></a>
  <a href="https://alphaeuron.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/alpha-euron-dark.svg"><img src="docs/assets/brand/alpha-euron-light.svg" alt="Alpha Euron: where school kids grow creativity and tech skills with AI. Visit alphaeuron.com" width="31%"></picture></a>
</p>

<p align="center">
  <a href="https://www.instagram.com/euron_official"><img src="https://img.shields.io/badge/Instagram-E4405F?style=flat-square&logo=instagram&logoColor=white" alt="Instagram"></a>
  <a href="https://www.linkedin.com/company/euronone/posts/"><img src="https://img.shields.io/badge/LinkedIn-0A66C2?style=flat-square&logo=linkedin&logoColor=white" alt="LinkedIn"></a>
  <a href="https://x.com/euron712"><img src="https://img.shields.io/badge/X-000000?style=flat-square&logo=x&logoColor=white" alt="X"></a>
  <a href="https://www.youtube.com/@Euron-official"><img src="https://img.shields.io/badge/YouTube-FF0000?style=flat-square&logo=youtube&logoColor=white" alt="YouTube"></a>
  <a href="https://whatsapp.com/channel/0029VaeeJwq9RZAfPW9P2l07"><img src="https://img.shields.io/badge/WhatsApp_channel-25D366?style=flat-square&logo=whatsapp&logoColor=white" alt="WhatsApp channel"></a>
</p>

---

## 📚 Table of contents

- [Why ManufacturingOS](#-why-manufacturingos)
- [At a glance](#-at-a-glance)
- [Screenshots](#️-screenshots)
- [Features](#-features)
- [Architecture](#-architecture)
- [Tech stack](#-tech-stack)
- [Prerequisites](#-prerequisites)
- [Quickstart](#-quickstart)
- [Demo logins](#-demo-logins)
- [Explore the repository](#-explore-the-repository)
- [API](#-api)
- [Configuration](#-configuration)
- [Security model](#-security-model)
- [Testing](#-testing)
- [Documentation](#-documentation)
- [Roadmap](#️-roadmap)
- [FAQ](#-faq)
- [Contributing, security and license](#-contributing-security-and-license)

## 💡 Why ManufacturingOS

MES software usually fragments across spreadsheets, MRP tools and shop-floor
paperwork, and the parts that matter, material availability, revision
control and inventory integrity, drift apart. ManufacturingOS puts every step
on one enforced path: MRP nets against real on-hand stock, the release gate
checks material prerequisites, and stock changes are ledger postings, so
nothing can silently disagree.

| Problem | What ManufacturingOS does |
| --- | --- |
| Work order released without material | Release gate blocks it unless an audited `override` is given. |
| A BOM revision silently changes a running job | Work orders pin the released BOM/routing revision at creation. |
| Stock hand-edited after the fact | Balances are derived from the immutable `stockMovements` ledger only. |
| MRP ignores reservations | Requirements net against on-hand minus active reservations. |
| Tenants see each other's data | Org scope + site authorisation on every service read/write. |
| Super Admin pokes around production | Super Admin is platform-only; production lists come back empty. |

## 📊 At a glance

| | |
| --- | --- |
| **Tenancy** | Organisations, sites, users with `siteIds`. 8 seeded roles, permission map in `packages/permissions`. |
| **Master data** | Products, versioned BOMs, routings, work centres, machines, warehouses, departments, vendors, customers. |
| **Planning** | Plans with MRP explosion (multi-level, scrap factor), netting, shortages, capacity check. Sales-order-driven planning. |
| **Work orders** | Full state machine with release gate, operation sequencing, auto-reservation, audit history. |
| **Inventory** | Immutable ledger, FEFO suggestion, expiry report, cycle counting via ledger adjustment. |
| **Shop floor** | Operation start/report/complete, downtime categories, OEE, work-centre utilisation, kanban board. |
| **Quality** | Inspection plans, auto-NCR on failure, dispositions, CAPA with verify-before-close, SPC control charts. |
| **Costing** | Estimate vs actual cost sheets with variance and approval. |
| **Store** | Single JSON file, atomic writes (`temp file + rename`). In-memory mode for tests. |
| **Dependencies** | Zero. `node:http` and the standard library only. |
| **Tests** | 41 passing, split per module in `apps/api/test/`. |
| **License** | MIT |

## 🖼️ Screenshots

The screenshots below were captured from the real app in a headless browser against the
seeded demo data.

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/dashboard.png" alt="Management Dashboard"><br><sub><b>Dashboard.</b> Active work orders, rejection and inspection failure rates, low-stock materials.</sub></td>
    <td width="50%"><img src="docs/assets/screenshots/work-orders.png" alt="Work Orders"><br><sub><b>Work Orders.</b> Lifecycle table with release-gate status and pinned BOM revision.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshots/planning.png" alt="Production Planning and MRP"><br><sub><b>Planning &amp; MRP.</b> Create a plan, run the explosion, check work-centre capacity.</sub></td>
    <td><img src="docs/assets/screenshots/inventory.png" alt="Materials and Inventory"><br><sub><b>Inventory.</b> Ledger-derived stock positions with receive, issue and reserve actions.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshots/shopfloor.png" alt="Shop-Floor Terminal"><br><sub><b>Shop Floor.</b> Machine statuses, active work orders and downtime recording.</sub></td>
    <td><img src="docs/assets/screenshots/quality.png" alt="Quality Management"><br><sub><b>Quality.</b> Inspection entry, open NCRs with quarantine, and CAPA tracking.</sub></td>
  </tr>
</table>

## ✨ Features

#### 🏢 Platform & tenancy
- Super Admin: organisations, sites, subscriptions (plan/status/seats), platform overview, audit log.
- Org isolation and site authorisation enforced in the service layer, not just the UI.
- RBAC permission map (`packages/permissions`); Super Admin blocked from production operations.
- Login rate limiting (5 failed attempts per IP per 10 minutes → `429`) with auth-failure auditing.

#### 📦 Master data
- Products with type, UoM, unit cost, min/max/reorder levels; code unique per org.
- Versioned BOMs and routings: `DRAFT → RELEASED → OBSOLETE`; released revisions immutable.
- Work centres, machines (with status), warehouses, departments, vendors, customers.

#### 📅 Planning & MRP
- Production plans with approval/cancel workflow.
- Multi-level BOM explosion with scrap factor; netting against on-hand minus reservations; shortages and capacity check.
- Sales orders convert to production plans exactly once.

#### 🏭 Work orders
- State machine: `DRAFT → PLANNED → RELEASED → IN_PROGRESS ⇄ ON_HOLD → COMPLETED → CLOSED` (plus `CANCELLED`).
- Release gate on material prerequisites; audited authorised exception via `override`.
- Operations run in sequence; quantity reports bounded by remaining authorised quantity; completed operations immutable.
- Auto-reserve materials on release or on demand; full status history per work order.

#### 🧾 Inventory (ledger)
- Immutable `stockMovements` ledger: receive, reserve, issue (FIFO reservation consumption, transactional rollback), adjust (reason required), transfer (paired OUT/IN).
- Batch-level stock view, low/out-of-stock report, FEFO suggestion, expiry report.
- Cycle counting: variance corrected through a ledger adjustment, never a stock edit.

#### 🛠️ Shop floor
- Operation start/report/complete with good / rejected / rework / scrap and labour & machine hours.
- Downtime recording with validated categories; machine status changes.
- OEE calculation, work-centre capacity utilisation, kanban board of work orders.

#### ✅ Quality
- Inspection plans with per-parameter min/max; evaluation → PASS / FAIL.
- Failed inspection auto-creates an NCR with quarantine; NCR dispositions (ACCEPT / REJECT / REWORK / SCRAP / CONDITIONAL_ACCEPT).
- CAPA lifecycle: create → verify → close (close blocked until verified); CAPA auto-created from NCR.
- SPC control charts: mean, sample σ, 3σ LCL/UCL, out-of-control flags.

#### 💰 Costing & analytics
- Cost estimate from BOM + routing rates; actual cost from issued materials and reported hours; variance = actual − estimate; approval workflow.
- Management dashboard, production analytics by period/site, rejection and scrap rates, work-centre utilisation, audit-log endpoint, CSV export, canvas charts.

#### 🔌 Cross-cutting
- Domain events emitted on workflow changes; worker consumes them (in-process + polling).
- `GET /health`, security headers, structured request logging, graceful shutdown.
- Docker / Docker Compose, backup script, deployment guide.

## 🏗️ Architecture

```
client ──► apps/api/src/server.js   (thin HTTP router; guards, JSON)
                │
                ▼
        apps/api/src/services.js    (workflow services, transactions, events)
                │
                ▼
        apps/api/src/domain.js      (pure rules: state machines, MRP, OEE, ledger)
                │
                ▼
        apps/api/src/store.js       (in-memory Maps, atomic save to data/db.json)
                │
        apps/web/public/            (vanilla JS SPA, served by the API)
        apps/worker/index.js        (domain-event consumer)
```

| Layer | Responsibility |
| --- | --- |
| `server.js` | Routing only: auth guards, permission checks, JSON in/out, security headers, rate limiting. |
| `services.js` | Workflows: masters, plans, MRP, work orders, inventory, quality, costing. Emits domain events. |
| `domain.js` | Pure, I/O-free rules, unit-testable in isolation. Money in integer minor units (paise). |
| `store.js` | Collection definitions; in-memory Maps persisted atomically to `data/db.json`. |
| `seed.js` | Deterministic demo data: one org, two sites, masters, released BOM/routing, stock, one work order. |

## 🧰 Tech stack

- **Runtime:** Node.js 18+ (developed on 20): no framework, no dependencies.
- **Persistence:** single-file JSON store with atomic writes.
- **UI:** dependency-free vanilla JS SPA, served by the API itself.
- **Tests:** `node:test` + `node:assert`, no test framework to install.
- **Deployment:** npm, or Docker / Docker Compose (`node:20-alpine`, non-root).

## 📋 Prerequisites

- Node.js 18 or newer. Nothing else: there are no dependencies to install
  beyond linking the local npm workspaces.

## 🚀 Quickstart

```bash
git clone https://github.com/euron-sde-team/manufacturing-os.git
cd manufacturing-os
npm install --workspaces --ignore-scripts   # links the local packages only
npm start                                    # http://localhost:4000
SEED_ON_START=true npm start                # demo data (see below)
npm test                                     # 41 tests
```

First boot creates `data/db.json`. Demo data is opt-in: set
`SEED_ON_START=true` to seed one organisation, two sites, masters, a
released BOM/routing, stock and one released work order. Without it, the
store starts empty. The API serves the web UI from `apps/web/public/`. Use
`PORT=8080 npm start` to change the port. The background worker runs with
`npm run worker`.

Docker:

```bash
docker compose up --build
```

See [docs/deployment.md](docs/deployment.md) for Docker, environment
variables, backups and the production checklist.

## 🔑 Demo logins

| Email | Password | Role |
| --- | --- | --- |
| `superadmin@manufacturingos.local` | `SuperAdmin@123` | SUPER_ADMIN |
| `admin@alpha.local` | `Alpha@123` | ORG_ADMIN |
| `manager@alpha.local` | `Manager@123` | SITE_MANAGER (Pune) |
| `planner@alpha.local` | `Planner@123` | PRODUCTION_PLANNER |
| `operator@alpha.local` | `Operator@123` | OPERATOR |
| `quality@alpha.local` | `Quality@123` | QUALITY_INSPECTOR |
| `store@alpha.local` | `Store@123` | STOREKEEPER |
| `nashik@alpha.local` | `Nashik@123` | SITE_MANAGER (Nashik) |

## 🗂️ Explore the repository

```
manufacturing-os/
  apps/
    api/        HTTP layer + services + domain rules + seed (src/)
    web/        Single-page UI served by the API (public/)
    worker/     Domain-event consumer (notifications / audit enrichment)
  packages/
    shared-types/    roles, lifecycles, statuses, enums
    validation/      err/need/numField/round2 input helpers
    permissions/     role -> permission map (RBAC)
    domain-events/   event types, envelope, in-process emitter
    ui/              shared formatting / escaping / status-pill helpers
  database/     schema.md (collection -> table mapping), seed-notes.md
  docs/         business-rules.md, coverage.md, deployment.md
  scripts/      smoke-4071.sh (HTTP lifecycle check), backup.sh
```

## 🔌 API

85 routes. Base URL `http://localhost:4000`. All `/api/*` routes (except
`POST /api/auth/login`) require `Authorization: Bearer <token>`.

| Area | Routes |
| --- | --- |
| Health & auth | `GET /health` · `POST /api/auth/login` · `GET /api/auth/me` |
| Platform | `GET /api/platform/overview` (Super Admin) · `GET/POST /api/organizations` · `PATCH /api/organizations/:id` · `GET/PATCH /api/organizations/:id/subscription` · `GET /api/audit-logs` |
| Masters | `GET/POST /api/products` · `GET/POST /api/boms` + `POST /api/boms/:id/release` · `GET/POST /api/routings` + `POST /api/routings/:id/release` · `GET/POST /api/machines` + `PATCH /api/machines/:id/status` · `GET/POST /api/warehouses` · `GET/POST /api/departments` · `GET/POST /api/work-centers` · `GET/POST /api/vendors` · `GET/POST /api/customers` · `GET /api/sites` |
| Planning | `GET/POST /api/plans` · `POST /api/plans/:id/mrp` · `POST /api/plans/:id/transition` · `GET /api/capacity` · `GET /api/routings/:id/capacity` · `GET/POST /api/sales-orders` · `POST /api/sales-orders/:id/plan` |
| Work orders | `GET/POST /api/work-orders` · `GET /api/work-orders/:id` · `POST /api/work-orders/:id/transition` · `POST /api/work-orders/:id/auto-reserve` · `POST .../operations/:seq/start` · `POST .../operations/:seq/complete` · `POST .../report` · `GET /api/kanban` |
| Inventory | `GET /api/inventory` · `GET /api/inventory/movements` · `POST /api/inventory/{receive,reserve,issue,adjust,transfer}` · `GET /api/inventory/low-stock` · `GET /api/inventory/batches` · `GET /api/inventory/expiry` · `GET /api/inventory/fefo` · `POST /api/inventory/cycle-count` · `GET /api/inventory/cycle-counts` |
| Shop floor | `POST /api/downtime` · `GET /api/oee` |
| Quality | `GET/POST /api/inspection-plans` · `POST /api/inspections` · `GET /api/inspections` · `GET /api/ncrs` · `POST /api/ncrs/:id/disposition` · `POST /api/ncrs/:id/capa` · `GET/POST /api/capas` · `POST /api/capas/:id/{verify,close}` · `GET /api/spc` |
| Costing & analytics | `POST /api/work-orders/:id/cost/{estimate,actual}` · `GET /api/work-orders/:id/cost` · `POST /api/cost-sheets/:id/approve` · `GET /api/dashboard` · `GET /api/analytics/production` |

## ⚙️ Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port the API listens on. |
| `NODE_ENV` | unset | Set to `production` in deployments. |
| `MES_DB_FILE` | `data/db.json` | Override the JSON store path. |
| `SEED_ON_START` | unset (off) | Set to `true` to seed demo data on first boot when the store is empty. Leave unset for a blank start. |

See `.env.example`. The store is written atomically on every change
(temp file + rename). Back up `data/db.json` with `scripts/backup.sh`.

## 🔒 Security model

- **Tenancy is enforced server-side.** Every service call checks org scope
  (`scopeOrg`) and site authorisation (`assertSiteAccess`); list endpoints
  filter by the same visibility rule. The Super Admin sees no production
  records.
- **RBAC per route** from `packages/permissions`. Write endpoints check a
  permission, not just authentication.
- **Passwords** are salted SHA-256 hashes; sessions are opaque tokens.
- **Release gate and revision pinning** are domain rules, not UI checks.
- **Inventory** can only change through ledger postings; adjustments
  require a reason.
- **HTTP hardening:** security headers on every response, JSON request
  logging, login rate limiting with auth-failure auditing, graceful
  shutdown. The API is plain HTTP: put a TLS-terminating reverse proxy
  in front of it in production.

## 🧪 Testing

```bash
npm test
```

41 tests in 12 files under `apps/api/test/`, one file per module
(`auth`, `bom`, `planning`, `work-orders`, `inventory`, `shopfloor`,
`quality`, `costing`, `masters`, `analytics`, `http`,
`production-readiness`). HTTP behaviour is tested against a real server
on port 4072; the full work-order lifecycle over HTTP is exercised by
`scripts/smoke-4071.sh`:

```bash
PORT=4071 npm start
bash scripts/smoke-4071.sh   # 39 checks
```

CI runs the suite on Node 18, 20 and 22 (`.github/workflows/ci.yml`).

## 📚 Documentation

- [docs/business-rules.md](docs/business-rules.md): tenancy, BOM/routing,
  planning, work orders, inventory, quality, costing rules.
- [docs/coverage.md](docs/coverage.md): feature-by-feature status with
  the file and test that proves each row. Nothing is marked done without
  code and a test exercising it.
- [docs/deployment.md](docs/deployment.md): npm, Docker, Docker Compose,
  environment variables, backups, production checklist.
- [database/schema.md](database/schema.md): collection → table mapping for
  a future PostgreSQL migration.
- [database/seed-notes.md](database/seed-notes.md): what the demo seed creates.

## 🗺️ Roadmap

- Separate production-line model (currently modelled as work centres).
- Subscription billing and invoicing.
- Inspection work-order validation.
- Deeper platform monitoring (activity timelines, not just counts).
- PostgreSQL + NestJS production stack (schema already mapped in
  `database/schema.md`).
- Email notifications.

## ❓ FAQ

**Does it need a database or any npm dependencies?**
No. One Node process, the standard library only. State lives in
`data/db.json`, written atomically. `npm install` only links the local
workspaces.

**Can I change a released BOM?**
No. Released BOMs and routings are immutable. Create a new revision;
existing work orders keep the revision they pinned at creation.

**How do I get stock in without a purchase order?**
Use `POST /api/inventory/receive` (warehouse, product, quantity, optional
batch / expiry). Everything goes through the ledger.

**Is this production-ready?**
For local and demo use, yes: hardening (health endpoint, headers,
logging, rate limiting, graceful shutdown) is in place. For real traffic,
see [Known limitations](#known-limitations) and
[docs/deployment.md](docs/deployment.md): use a TLS-terminating reverse
proxy and schedule backups. The PostgreSQL stack is still a roadmap item.

**Where is the UI?**
`apps/web/public/`: a single-page app served by the API itself. Sign in
with any demo login above.

## ⚠️ Known limitations

- **Single-process, file-backed store.** `data/db.json` is not
  concurrent-safe; do not run multiple instances. A PostgreSQL migration
  path is mapped in `database/schema.md`.
- **Plain HTTP.** The API does not terminate TLS; run a reverse proxy
  (Caddy, nginx, Traefik) in front of it.
- **Passwords use SHA-256 with a salt**, not a modern password hash
  (bcrypt/argon2). Acceptable for this slice; upgrade before real users.
- **Demo data is opt-in.** Set `SEED_ON_START=true` to seed demo data;
  leave it unset in production so the store starts empty.
- **Rate limiting is in-memory**, per process; it resets on restart.
- Production lines are modelled as work centres; billing/invoicing and
  email notifications are not implemented.

<h3 align="center">Built with Euron Code</h3>

<p align="center">This repository was built with <b><a href="https://euron.one/code-agent">Euron Code</a></b>, the terminal coding agent for Euron students, from the people who build these platforms. If you like how this repository is built, come and see what we build with it.</p>

---

## 🤝 Contributing, security and license

Contributions are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

Released under the [MIT License](LICENSE). Copyright (c) 2026 ENGAGESPHERE TECHNOLOGY PRIVATE LIMITED and the ManufacturingOS contributors.

*Built with Euron Code.*
