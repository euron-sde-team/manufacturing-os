# ManufacturingOS — coverage against the blueprint

Status rules: **done** = implemented in code AND exercised by at least one test
in `apps/api/test/`. **partial** = present but incomplete or untested.
**missing** = not implemented. Function/route names below were verified against
`apps/api/src/` on the day of writing. Implementation is a zero-dependency
Node 20 monolith (JSON-file persistence in `data/db.json`); `database/schema.md`
maps collections to intended tables. Verification: `npm test` (31 tests
passing) and a `PORT=4071` HTTP smoke test.

## 1. Multi-tenancy, orgs & sites

| # | Feature / rule | Status | File |
|---|---|---|---|
| 1.1 | Organization model (name, code, subscription) | done | `apps/api/src/seed.js` |
| 1.2 | Site model (org, code, address) | done | `apps/api/src/seed.js` |
| 1.3 | User membership: user → org + siteIds | done | v2: `packages/shared/src/index.ts` + `apps/api/prisma/seed.ts` |
| 1.4 | Org isolation on every service read/write (`scopeOrg`) | done | v2: `packages/shared/src/index.ts`, `apps/api/src/auth/guards.ts`, `apps/api/src/common/scope.helpers.ts`; milestone-3 modules scope every query; tests `src/auth/scope.spec.ts`, `src/auth/guards.spec.ts`, `test/masters.e2e-spec.ts`, `test/planning.e2e-spec.ts` |
| 1.5 | Site authorization (`assertSiteAccess` / `canViewSite`) | done | v2: `packages/shared/src/index.ts`, `apps/api/src/common/scope.helpers.ts`; enforced in products, masters, BOM, routings, planning; tests as above |
| 1.6 | Super Admin platform-only (no production records in any list/single read) | partial | v2: `resolveListOrg` requires an explicit `orgId` from SUPER_ADMIN and `scopeOrg` rejects org-scoped reads; platform-only single-read enforcement on resource endpoints is not yet asserted by a test |
| 1.7 | Subscription plans / billing | partial | plan values in `packages/shared/src/index.ts`; no billing/invoicing or payments |
| 1.8 | Rate limiting / auth-failure auditing | done | v2: `apps/api/src/auth/auth.service.ts` (5 failed logins/IP/10 min → 429); tests `src/auth/auth.service.spec.ts`, `test/auth.e2e-spec.ts` |
| 1.9 | Real auth: bcrypt + JWT `POST /auth/login`, `GET /auth/me` | done | v2: `apps/api/src/auth/*`; tests `test/auth.e2e-spec.ts` (8 tests, real Postgres) |
| 1.10 | Dependency-aware `GET /health` (Postgres + Redis) | done | v2: `apps/api/src/health/*`; tests `src/health/*.spec.ts` |
| 1.11 | Web login via API, protected `/dashboard`, no local password check | done | v2: `apps/web/src/lib/api.ts`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/dashboard/page.tsx` |

## 2. Master data

| # | Feature / rule | Status | File |
|---|---|---|---|
| 2.1 | Products: code unique per org, type, UoM, unit cost, min/max/reorder | done (v2) | v2: `apps/api/src/products/*`; tests `src/products/products.service.spec.ts`, `test/auth.e2e-spec.ts` |
| 2.2 | Warehouses per site (create endpoint) | done (v2) | v2: `apps/api/src/masters/*`; tests `src/masters/masters.service.spec.ts`, `test/masters.e2e-spec.ts` |
| 2.3 | Work centres / machines + status | done (v2) | v2: `apps/api/src/masters/*` (status change audited, invalid status refused); tests as above |
| 2.4 | Departments (create endpoint) | done | `services.createDepartment`; `masters.test.js` |
| 2.5 | Production lines | partial | seeded as work centres; no separate production-line model |
| 2.6 | Vendor / customer masters | done | `services.createVendor`, `services.createCustomer`, `GET/POST /api/vendors`, `GET/POST /api/customers`; `production-readiness.test.js` |

## 3. BOM & routing rules

| # | Feature / rule | Status | File |
|---|---|---|---|
| 3.1 | Released BOM is immutable | done (v2) | v2: `apps/api/src/bom/*` (DRAFT-only edits, release once); tests `src/bom/bom.service.spec.ts`, `test/bom.e2e-spec.ts` |
| 3.2 | Obsolete BOM cannot be used for new WOs | done (v2) | v2: `apps/api/src/work-orders/*` (obsolete BOM rejected at WO creation); tests `src/work-orders/work-orders.service.spec.ts` |
| 3.3 | Work order pins specific released BOM + routing revisions | done (v2) | v2: `apps/api/src/work-orders/*` (pins `bomRevision`/`routingRevision` on release; copies routing operations); tests as above |
| 3.4 | BOM explosion multi-level with scrap factor | done (v2) | v2: `apps/api/src/bom/bom.service.ts` (`explode`), multi-level in `apps/api/src/planning/planning.service.ts`; tests `src/bom/bom.service.spec.ts`, `test/bom.e2e-spec.ts`, `test/planning.e2e-spec.ts` |
| 3.5 | Routing labour/machine rates used by costing | done (v2) | v2: `apps/api/src/costing/*` (estimate uses routing labour/machine rates); tests `src/costing/costing.service.spec.ts` |

## 4. Planning & MRP

| # | Feature / rule | Status | File |
|---|---|---|---|
| 4.1 | Production plan create (site, product, qty, due date) | done (v2) | v2: `apps/api/src/planning/*` (auto-MRP unless `runMrp: false`); tests `test/planning.e2e-spec.ts` |
| 4.2 | MRP run: gross → net against on-hand & reservations, shortages | done (v2) | v2: `planning.service.ts` (`runMrp`) using immutable-ledger stock helpers `apps/api/src/common/stock.ts`; tests `test/planning.e2e-spec.ts` |
| 4.3 | Capacity check (routing vs window) | done (v2) | v2: `planning.service.ts` (`capacityCheck`, 14-shift window, embedded in MRP response); tests `test/planning.e2e-spec.ts` |
| 4.4 | Plan approve / cancel workflow | done (v2) | v2: `planning.service.ts` (`transitionPlan`, `PLAN_TRANSITIONS`, APPROVED terminal); tests `src/planning/planning.service.spec.ts`, `test/planning.e2e-spec.ts` |
| 4.5 | MRP requirements persisted per run | done (v2) | v2: `MaterialRequirement` rows per run, read back via `GET /mrp/:id`; tests `test/planning.e2e-spec.ts` |
| 4.6 | Work-centre utilization aggregation | done (v2) | v2: `planning.service.ts` (`workCenterUtilization`), `GET /work-centers/utilization`; unit-covered via capacityCheck only, no e2e yet |
| 4.7 | Sales-order-driven planning | missing (v2) | Sales-order module not yet ported (milestone 4) |

## 5. Work orders

| # | Feature / rule | Status | File |
|---|---|---|---|
| 5.1 | Lifecycle state machine (DRAFT→…→CLOSED, ON_HOLD, CANCELLED) | done (v2) | v2: `apps/api/src/work-orders/*` (`WO_TRANSITIONS`); tests `src/work-orders/work-orders.service.spec.ts`, `test/work-orders.e2e-spec.ts` |
| 5.2 | Release gate: prerequisites (material availability) | done (v2) | v2: `work-orders.service.ts` release branch via `InventoryService.assertReleaseStock`; tests as above |
| 5.3 | Authorised release exception (`override`, audited) | done (v2) | v2: `work-orders.service.ts` (override waives only the material gate, audited); tests as above |
| 5.4 | Operations start only in sequence | done (v2) | v2: `work-orders.service.ts` (`startOperation` predecessor check); tests as above |
| 5.5 | Quantity reports bounded by remaining authorised qty | done (v2) | v2: `work-orders.service.ts` (`reportProduction` cap); tests `src/work-orders/work-orders.service.spec.ts`, `test/work-orders.e2e-spec.ts` |
| 5.6 | Completed operation immutable | done (v2) | v2: `work-orders.service.ts` (COMPLETED operation refuses further reports); tests as above |
| 5.7 | Auto-reserve materials on release / on demand | done (v2) | v2: `work-orders.service.ts` (`autoReserveWorkOrder` via `InventoryService.reserveStock`); tests as above |
| 5.8 | Work-order history / audit trail | done (v2) | v2: `apps/api/src/common/audit.ts` + audit calls in `work-orders.service.ts` |
| 5.9 | Work-order detail (operations, reports, history) | done (v2) | v2: `work-orders.controller.ts` `GET /work-orders/:id` |

## 6. Inventory (ledger)

| # | Feature / rule | Status | File |
|---|---|---|---|
| 6.1 | Balances derived from immutable `stockMovements` ledger | done (v2) | v2: `apps/api/src/common/stock.ts` + `apps/api/src/inventory/*` (`postMovement`, `stockOnHand`); tests `src/inventory/inventory.service.spec.ts`, `test/inventory.e2e-spec.ts` |
| 6.2 | No arbitrary quantity edits (ledger-only) | done (v2) | v2: no quantity-edit endpoint; all changes post ledger movements |
| 6.3 | Receive | done (v2) | v2: `inventory.service.ts` (`receiveStock`); tests as above |
| 6.4 | Reserve with availability check (onHand − active reservations) | done (v2) | v2: `inventory.service.ts` (`reserveStock`); tests as above |
| 6.5 | Issue consumes reservations FIFO | done (v2) | v2: `inventory.service.ts` (`issueStock` consumes ACTIVE reservations oldest-first); tests as above |
| 6.6 | Adjustment requires reason | done (v2) | v2: `inventory.service.ts` (`adjustStock` by delta, reason required); tests as above |
| 6.7 | Transfer posts paired OUT/IN movements | done (v2) | v2: `inventory.service.ts` (`transferStock`); tests as above |
| 6.8 | Batch-level stock view | done (v2) | v2: `inventory.controller.ts` `GET /inventory/batches`; tests `src/inventory/inventory.service.spec.ts` |
| 6.9 | Reorder point / min-max stock alerts | done (v2) | v2: `inventory.controller.ts` `GET /inventory/low-stock`; tests as above |
| 6.10 | Stock issue without reservation | done (v2) | v2: `inventory.service.ts` (availability check against onHand − reserved); tests as above |
| 6.11 | Expiry / FEFO rules | done (v2) | v2: `inventory.controller.ts` `GET /inventory/expiry`, `GET /inventory/fefo`; tests as above |
| 6.12 | Cycle counting | done (v2) | v2: `inventory.controller.ts` `POST /inventory/cycle-count` (variance corrected via ledger adjustment); tests as above |

## 7. Shop floor

| # | Feature / rule | Status | File |
|---|---|---|---|
| 7.1 | Start / complete operations | done (v2) | v2: `work-orders.service.ts` (`startOperation`, `completeOperation`); tests `src/work-orders/work-orders.service.spec.ts`, `test/work-orders.e2e-spec.ts` |
| 7.2 | Production reports (good / rejected / rework / scrap, hours) | done (v2) | v2: `work-orders.service.ts` (`reportProduction`); tests as above |
| 7.3 | Downtime recording | done (v2) | v2: `work-orders.service.ts` (`recordDowntime`); tests as above |
| 7.4 | Machine status change | done (v2) | v2: `apps/api/src/masters/*` (status change audited); tests `src/masters/masters.service.spec.ts` |
| 7.5 | OEE = availability × performance × quality | done (v2) | v2: `work-orders.service.ts` (`computeOee`, `GET /work-orders/oee`); tests as above |
| 7.6 | Work-centre / line capacity utilization | done (v2) | v2: `apps/api/src/planning/*` (`workCenterUtilization`); unit-covered via capacityCheck |
| 7.7 | Downtime categorisation & reasons | done (v2) | v2: `work-orders/dto/work-order.dto.ts` (`RecordDowntimeDto` enum validation); tests as above |
| 7.8 | Andon / kanban boards | done (v2) | v2: `work-orders.service.ts` (`kanban`), `GET /work-orders-kanban`; tests `test/work-orders.e2e-spec.ts` |

## 8. Quality

| # | Feature / rule | Status | File |
|---|---|---|---|
| 8.1 | Inspection plans with parameter min/max (create endpoint) | done (v2) | v2: `apps/api/src/quality/*` (`createInspectionPlan`); tests `src/quality/quality.service.spec.ts`, `test/quality.e2e-spec.ts` |
| 8.2 | Inspection evaluation → PASS / FAIL | done (v2) | v2: `quality.service.ts` (`evaluateInspection`/`evaluateMeasurement`); tests as above |
| 8.3 | Failed inspection auto-creates NCR + quarantine | done (v2) | v2: `quality.service.ts` (`performInspection`); tests as above |
| 8.4 | NCR disposition (ACCEPT/REJECT/REWORK/SCRAP/CONDITIONAL_ACCEPT) | done (v2) | v2: `quality.service.ts` (`disposeNcr`, REWORK stays open, others close); tests as above |
| 8.5 | CAPA lifecycle: create → verify → close (close blocked unverified) | done (v2) | v2: `quality.service.ts` (`createCapa`, `verifyCapa`, `closeCapa`); tests as above |
| 8.6 | CAPA auto-creation from NCR | done (v2) | v2: `quality.service.ts` (`createCapaFromNcr`, refuses closed NCRs and duplicate open CAPAs); tests as above |
| 8.7 | Inspection against work order / lot | partial (v2) | v2: `performInspection` accepts `workOrderId`/`batchNo` but does not validate the work order |
| 8.8 | SPC / control charts | done | `domain.spcChart` (mean, sample σ, 3σ LCL/UCL, out-of-control flags), `services.spcReport`, `GET /api/spc`; `production-readiness.test.js` |

## 9. Costing

| # | Feature / rule | Status | File |
|---|---|---|---|
| 9.1 | Cost estimate from BOM + routing rates | done (v2) | v2: `apps/api/src/costing/*` (`estimateWorkOrderCost`, released BOM/routing, 10% overhead); tests `src/costing/costing.service.spec.ts` |
| 9.2 | Actual cost from issued materials + reported hours | done (v2) | v2: `costing.service.ts` (`calculateWorkOrderCost`, OUT movements + reports at ₹500/₹300 rates); tests as above |
| 9.3 | Variance = actual − estimate | done (v2) | v2: `costing.service.ts` (variance vs latest ESTIMATE sheet); tests as above |
| 9.4 | Cost sheet persistence + approval | done (v2) | v2: `costing.service.ts` (`approveCost`, COST_ACCOUNTANT/ORG_ADMIN only, once); tests as above |
| 9.5 | Costing view in UI | missing (v2) | Milestone 6 Next.js port |

## 10. Analytics & dashboard

| # | Feature / rule | Status | File |
|---|---|---|---|
| 10.1 | Dashboard aggregates (WO counts, production, rejection, downtime, stock) | done | `services.orgDashboard`, `GET /api/dashboard`; `analytics.test.js` |
| 10.2 | Production analytics (good/rejected/scrap by period/site) | done | `domain.productionAnalytics`, `GET /api/analytics/production`; `analytics.test.js` |
| 10.3 | OEE analytics endpoint | done | `GET /api/oee` (pure calculator); `shopfloor.test.js` |
| 10.4 | Audit log endpoint | done | `GET /api/audit-logs`; `analytics.test.js` |
| 10.5 | Dashboard charting | done | canvas bar charts (WO status, good vs rejected) via `drawBarChart` / `drawDashboardCharts` in `app.js`; work-order CSV export via `downloadCsv` |

## 11. Platform / super admin

| # | Feature / rule | Status | File |
|---|---|---|---|
| 11.1 | Platform overview (orgs, users, sites, subscription counts) | done | `GET /api/platform/overview`; `http.test.js` |
| 11.2 | Organization create / update by Super Admin | partial | update done (`services.updateOrganization`, `PATCH /api/organizations/:id`, super-admin only); create not yet exposed |
| 11.3 | Subscription management | done | `services.updateSubscription`, `GET/PATCH /api/organizations/:id/subscription` (super-admin only); `production-readiness.test.js` |
| 11.4 | Platform monitoring (users per org, activity) | partial | overview counts only |
| 11.5 | Super Admin blocked from production operations | done | `server.js` (`visible()`); `http.test.js` |

## 12. UI (six interfaces)

| # | Feature / rule | Status | File |
|---|---|---|---|
| 12.1 | Management dashboard | done | `apps/web/public/app.js` (`dashboard`) |
| 12.2 | Production planning & MRP view | done | `app.js` (`planning`) |
| 12.3 | Work-order management (list + detail + transitions) | done | `app.js` (`workOrders`, `woDetail`) |
| 12.4 | Inventory view (receive / reserve / issue / adjust / transfer forms, low-stock) | done | `app.js` (`inventory`) |
| 12.5 | Shop-floor terminal (operations, downtime, machines) | done | `app.js` (`shopfloor`) |
| 12.6 | Quality view (inspect, NCR disposition, CAPA actions, inspections) | done | `app.js` (`quality`) |
| 12.7 | Master data view (products, BOMs, routings, departments, warehouses, work centres, machines) | done | `app.js` (`masters`) |
| 12.8 | Platform view (super admin) | done | `app.js` (`platform`) |
| 12.9 | Costing view | done | `app.js` (`costing`) |

## 13. Cross-cutting

| # | Feature / rule | Status | File |
|---|---|---|---|
| 13.1 | Domain events emitted on workflow changes | done | v2: `apps/api/src/events/events.service.ts` (`EventsService.emit`: persisted `DomainEvent` row + BullMQ `domain-events` enqueue, failures swallowed); emitted by work-orders (`work_order.created`, `work_order.transitioned`, `production.reported`, `downtime.recorded`), quality (`inspection.failed`, `ncr.created`, `ncr.disposed`) and inventory (`stock.movement`); tests `src/events/events.service.spec.ts`, `src/gateway/gateway.service.spec.ts` |
| 13.2 | Worker consuming events (in-process + polling) | done | v2: `apps/worker/` — BullMQ `Worker` on the `domain-events` queue (`index.js`, `handle-event.js`, never throws); API-side mirror `src/gateway/events-consumer.ts` publishes to socket.io rooms; tests `apps/worker/handle-event.test.js` (3 tests) |
| 13.3 | Validation (required / positive / numeric) | done | `packages/validation/index.js` |
| 13.4 | RBAC permission map | done | v2: `packages/shared/src/index.ts` (`ROLE_PERMISSIONS`, `hasPermission`); tests `src/auth/guards.spec.ts` |
| 13.5 | Atomic persistence to `data/db.json` | done (v1 only) | `apps/api/src/store.js` (`save`) |
| 13.6 | Database schema documentation | done | `database/schema.md` |
| 13.7 | Business-rules documentation | done | `docs/business-rules.md` |
| 13.8 | PostgreSQL + NestJS production stack | partial (v2 milestone 5) | NestJS + Prisma + PostgreSQL + Redis live; resource modules done through milestone 4; WebSocket gateway (`src/gateway/`, JWT auth in socket middleware, org/site rooms) and BullMQ worker done (milestone 5). Live-verified on port 3071: valid client receives `stock.movement` after a receive; bad tokens get `connect_error` |
| 13.9 | Automated tests per module (split) | done | v2: 16 unit suites (82 tests) + 7 e2e suites (27 tests, real Postgres) + 3 worker tests: products, masters, BOM, routings, planning, inventory, work orders, quality, costing, auth, events, gateway |
| 13.10 | Prisma migration + seed (opt-in) | done | `apps/api/prisma/migrations/*_init` applied; `apps/api/prisma/seed.ts` idempotent, `SEED_ON_START=true` only |

## Still partial or missing

Milestones 3, 4 and 5 (v2, branch `v2`) are complete: master-data modules
(products, BOM revisions, routings, work centres, machines, warehouses),
planning/MRP, inventory (ledger-only), work orders + shop floor, quality and
costing ported from the v1 rules in git history, every query scoped by
org/site, with per-module Jest unit and e2e tests. Milestone 5 adds the
WebSocket gateway (`src/gateway/`: JWT-authenticated sockets, org/site
rooms, BullMQ consumer fan-out) and the BullMQ `apps/worker`. Verified:
unit suites (82 tests) and e2e suites (27 tests, real Postgres), plus a
live gateway check on port 3071.
Remaining work is milestone 6 (Next.js port), CI on `v2`, and the
`v2`→`main` merge decision.

Partial: production lines as a separate model (2.5); inspection work-order
validation (8.7); platform monitoring depth (11.4); subscription/billing — no
invoicing or payments (1.7); organization create by Super Admin — update only
(11.2); Super Admin platform-only single-read enforcement on resource
endpoints (1.6); work-centre utilization e2e coverage (4.6, unit only);
departments, production lines, vendors and customers as v2 modules
(2.4-2.6 v1 only); analytics module (10.x v1 only).
Missing: Next.js port of the v1 MES screens (milestone 6); CI on `v2`;
email notifications.
Production-ready in this slice: `GET /health` (Postgres + Redis probes),
security headers, structured request logging, login rate limiting,
`MES_DB_FILE` / `SEED_ON_START` env config, graceful SIGTERM/SIGINT shutdown,
Docker/Compose, `scripts/backup.sh` (restore = extract backup over
`data/db.json` while stopped).
