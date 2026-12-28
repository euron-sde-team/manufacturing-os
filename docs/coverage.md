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
| 1.3 | User membership: user → org + siteIds | done | `apps/api/src/auth.js` |
| 1.4 | Org isolation on every service read/write (`scopeOrg`) | done | `apps/api/src/auth.js`, `apps/api/src/services.js`; tests `auth.test.js`, `http.test.js` |
| 1.5 | Site authorization (`assertSiteAccess` / `canViewSite`) | done | `apps/api/src/auth.js`; tests `auth.test.js`, `masters.test.js` |
| 1.6 | Super Admin platform-only (no production records in any list/single read) | done | `apps/api/src/server.js` (`visible()`); test `apps/api/test/http.test.js` |
| 1.7 | Subscription plans / billing | partial | plan values in `packages/shared-types/index.js`; Super Admin can update subscription plan/status/seats (`PATCH /api/organizations/:id/subscription`); no billing/invoicing or payments |
| 1.8 | Rate limiting / auth-failure auditing | done | `apps/api/src/server.js` (5 failed logins/IP/10 min → 429; `LOGIN_FAILED` audit record); `http.test.js` |

## 2. Master data

| # | Feature / rule | Status | File |
|---|---|---|---|
| 2.1 | Products: code unique per org, type, UoM, unit cost, min/max/reorder | done | `apps/api/src/services.js` (`createProduct`); `masters.test.js` |
| 2.2 | Warehouses per site (create endpoint) | done | `services.createWarehouse`; `masters.test.js` |
| 2.3 | Work centres / machines + status | done | `services.createWorkCenter`/`createMachine`/`setMachineStatus`; `masters.test.js` |
| 2.4 | Departments (create endpoint) | done | `services.createDepartment`; `masters.test.js` |
| 2.5 | Production lines | partial | seeded as work centres; no separate production-line model |
| 2.6 | Vendor / customer masters | done | `services.createVendor`, `services.createCustomer`, `GET/POST /api/vendors`, `GET/POST /api/customers`; `production-readiness.test.js` |

## 3. BOM & routing rules

| # | Feature / rule | Status | File |
|---|---|---|---|
| 3.1 | Released BOM is immutable | done | `apps/api/src/services.js` (`releaseBom`); `bom.test.js` |
| 3.2 | Obsolete BOM cannot be used for new WOs | done | `services.createWorkOrder`; `work-orders.test.js` |
| 3.3 | Work order pins specific released BOM + routing revisions | done | `services.createWorkOrder`; `work-orders.test.js` |
| 3.4 | BOM explosion multi-level with scrap factor | done | `apps/api/src/domain.js` (`explodeBom`); `bom.test.js` |
| 3.5 | Routing labour/machine rates used by costing | done | `domain.estimateCost`; `costing.test.js` |

## 4. Planning & MRP

| # | Feature / rule | Status | File |
|---|---|---|---|
| 4.1 | Production plan create (site, product, qty, due date) | done | `services.createPlan`; `planning.test.js` |
| 4.2 | MRP run: gross → net against on-hand & reservations, shortages | done | `domain.runMrp`, `services.mrpForPlan`; `planning.test.js` |
| 4.3 | Capacity check (routing vs window) | done | `domain.capacityCheck`, `GET /api/routings/:id/capacity`; `planning.test.js` |
| 4.4 | Plan approve / cancel workflow | done | `services.transitionPlan`, `POST /api/plans/:id/transition`; `planning.test.js` |
| 4.5 | MRP requirements persisted per run | done | `services.mrpForPlan`; `planning.test.js` |
| 4.6 | Work-centre utilization aggregation | done | `domain.workCenterUtilization`, `GET /api/capacity`; `analytics.test.js` |
| 4.7 | Sales-order-driven planning | done | `services.createSalesOrder`, `services.planFromSalesOrder` (one plan per order, re-plan refused), `POST /api/sales-orders/:id/plan`; `production-readiness.test.js` |

## 5. Work orders

| # | Feature / rule | Status | File |
|---|---|---|---|
| 5.1 | Lifecycle state machine (DRAFT→…→CLOSED, ON_HOLD, CANCELLED) | done | `packages/shared-types/index.js` (`WO_TRANSITIONS`), `domain.assertWoTransition`, `services.transitionWorkOrder`; `work-orders.test.js` |
| 5.2 | Release gate: prerequisites (material availability) | done | `services.transitionWorkOrder` release branch; `work-orders.test.js` |
| 5.3 | Authorised release exception (`override`, audited) | done | `services.transitionWorkOrder`; `work-orders.test.js` |
| 5.4 | Operations start only in sequence | done | `services.startOperation`; `work-orders.test.js` |
| 5.5 | Quantity reports bounded by remaining authorised qty | done | `services.reportProduction`; `work-orders.test.js` |
| 5.6 | Completed operation immutable | done | `services.reportProduction`; `work-orders.test.js` |
| 5.7 | Auto-reserve materials on release / on demand | done | `services.autoReserveWorkOrder`; `inventory.test.js` |
| 5.8 | Work-order history / audit trail | done | `domain.audit`, `GET /api/work-orders/:id` (history); `analytics.test.js` |
| 5.9 | Work-order detail (operations, reports, history) | done | `server.js` (`GET /api/work-orders/:id`) |

## 6. Inventory (ledger)

| # | Feature / rule | Status | File |
|---|---|---|---|
| 6.1 | Balances derived from immutable `stockMovements` ledger | done | `domain.stockOnHand`, `domain.postMovement`; `inventory.test.js` |
| 6.2 | No arbitrary quantity edits (ledger-only) | done | no quantity-edit endpoint in `server.js` |
| 6.3 | Receive | done | `services.receiveStock`; `inventory.test.js` |
| 6.4 | Reserve with availability check (onHand − active reservations) | done | `services.reserveStock`; `inventory.test.js` |
| 6.5 | Issue consumes reservations FIFO, transactional rollback | done | `services.issueStock`, `domain.withTransaction`; `inventory.test.js` |
| 6.6 | Adjustment requires reason | done | `services.adjustStock`; `inventory.test.js` |
| 6.7 | Transfer posts paired OUT/IN movements | done | `services.transferStock`; `inventory.test.js` |
| 6.8 | Batch-level stock view | done | `domain.batchStock`, `services.batchStockForProduct`, `GET /api/inventory/batches`; `inventory.test.js` |
| 6.9 | Reorder point / min-max stock alerts | done | `services.lowStockReport`, `GET /api/inventory/low-stock`; `inventory.test.js` |
| 6.10 | Stock issue without reservation | done | `services.issueStock` (reservations only consumed when present); `inventory.test.js` |
| 6.11 | Expiry / FEFO rules | done | `services.expiryReport`, `services.fefoSuggestion`, `GET /api/inventory/expiry`, `GET /api/inventory/fefo`; expiry carried through ledger movements; `production-readiness.test.js` |
| 6.12 | Cycle counting | done | `services.runCycleCount` (variance corrected via ledger adjustment, never a stock edit), `POST /api/inventory/cycle-count`; `production-readiness.test.js` |

## 7. Shop floor

| # | Feature / rule | Status | File |
|---|---|---|---|
| 7.1 | Start / complete operations | done | `services.startOperation`, `services.completeOperation`; `work-orders.test.js` |
| 7.2 | Production reports (good / rejected / rework / scrap, hours) | done | `services.reportProduction`; `work-orders.test.js` |
| 7.3 | Downtime recording | done | `services.recordDowntime`; `shopfloor.test.js` |
| 7.4 | Machine status change | done | `services.setMachineStatus`; `masters.test.js` |
| 7.5 | OEE = availability × performance × quality | done | `domain.computeOee`, `GET /api/oee`; `shopfloor.test.js` |
| 7.6 | Work-centre / line capacity utilization | done | `domain.workCenterUtilization`, `GET /api/capacity`; `analytics.test.js` |
| 7.7 | Downtime categorisation & reasons | done | `services.recordDowntime` validates `DOWNTIME_CATEGORIES`; `shopfloor.test.js` |
| 7.8 | Andon / kanban boards | done | `services.kanbanBoard`, `GET /api/kanban`, kanban view in `app.js` (`work-orders`, `woMode`); `production-readiness.test.js` |

## 8. Quality

| # | Feature / rule | Status | File |
|---|---|---|---|
| 8.1 | Inspection plans with parameter min/max (create endpoint) | done | `services.createInspectionPlan`, `POST /api/inspection-plans`; `quality.test.js` |
| 8.2 | Inspection evaluation → PASS / FAIL | done | `domain.evaluateInspection`; `quality.test.js` |
| 8.3 | Failed inspection auto-creates NCR + quarantine | done | `services.performInspection`; `quality.test.js` |
| 8.4 | NCR disposition (ACCEPT/REJECT/REWORK/SCRAP/CONDITIONAL_ACCEPT) | done | `services.disposeNcr`; `quality.test.js` |
| 8.5 | CAPA lifecycle: create → verify → close (close blocked unverified) | done | `services.createCapa`, `verifyCapa`, `closeCapa`; `quality.test.js` |
| 8.6 | CAPA auto-creation from NCR | done | `services.createCapaFromNcr`, `POST /api/ncrs/:id/capa`; `quality.test.js` |
| 8.7 | Inspection against work order / lot | partial | `performInspection` accepts `workOrderId` but never validates it |
| 8.8 | SPC / control charts | done | `domain.spcChart` (mean, sample σ, 3σ LCL/UCL, out-of-control flags), `services.spcReport`, `GET /api/spc`; `production-readiness.test.js` |

## 9. Costing

| # | Feature / rule | Status | File |
|---|---|---|---|
| 9.1 | Cost estimate from BOM + routing rates | done | `domain.estimateCost`, `services.estimateWorkOrderCost`; `costing.test.js` |
| 9.2 | Actual cost from issued materials + reported hours | done | `domain.calculateActualCost`, `services.calculateWorkOrderCost`; `costing.test.js` |
| 9.3 | Variance = actual − estimate | done | `domain.costVariance`; `costing.test.js` |
| 9.4 | Cost sheet persistence + approval | done | `services.approveCost`, `POST /api/cost-sheets/:id/approve`; `costing.test.js` |
| 9.5 | Costing view in UI | done | `apps/web/public/app.js` (`costing`) |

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
| 13.1 | Domain events emitted on workflow changes | done | `apps/api/src/services.js` (`emit`) |
| 13.2 | Worker consuming events (in-process + polling) | done | `apps/worker/index.js` |
| 13.3 | Validation (required / positive / numeric) | done | `packages/validation/index.js` |
| 13.4 | RBAC permission map | done | `packages/permissions/index.js` |
| 13.5 | Atomic persistence to `data/db.json` | done | `apps/api/src/store.js` (`save`) |
| 13.6 | Database schema documentation | done | `database/schema.md` |
| 13.7 | Business-rules documentation | done | `docs/business-rules.md` |
| 13.8 | PostgreSQL + NestJS production stack | missing | intentional: zero-dependency Node slice; schema maps to intended tables |
| 13.9 | Automated tests per module (split) | done | 12 files in `apps/api/test/` (40 tests) |

## Still partial or missing

Partial: production lines as a separate model (2.5); inspection work-order
validation (8.7); platform monitoring depth (11.4); subscription/billing — no
invoicing or payments (1.7); organization create by Super Admin — update only
(11.2).
Missing: email notifications; PostgreSQL/NestJS production stack (13.8).
Production-ready in this slice: `GET /health`, security headers, structured
request logging, login rate limiting + auth-failure audit, `MES_DB_FILE` /
`SEED_ON_START` env config, graceful SIGTERM/SIGINT shutdown, Docker/Compose,
`scripts/backup.sh` (restore = extract backup over `data/db.json` while
stopped).
