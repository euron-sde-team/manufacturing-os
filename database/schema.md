# ManufacturingOS — data model

The zero-dependency build persists every collection below as a Map in
`data/db.json` (written atomically via a temp file + rename). `apps/api/src/store.js`
owns the collection list; a production PostgreSQL/Prisma migration would map
1:1 onto these tables. Every tenant-owned row carries `orgId`; site-owned rows
also carry `siteId`. Stock balances are **never** stored as editable fields —
they are always derived from the immutable `stock_movements` ledger.

## Tenancy & access

| Table | Key fields |
| --- | --- |
| `orgs` | `id`, `code`, `name`, `industry`, `currency`, `timezone`, `status` |
| `subscriptions` | `orgId`, `plan` (TRIAL/STARTER/PROFESSIONAL/ENTERPRISE), `status`, `seats` |
| `sites` | `orgId`, `code`, `name`, `address`, `status` |
| `departments` | `orgId`, `siteId`, `name` |
| `users` | `email`, `passwordSalt`, `passwordHash` (SHA-256), `name`, `role`, `orgId`, `siteIds[]`, `active` |
| `auditLogs` | `orgId`, `siteId`, `actorId`, `entityType`, `entityId`, `action`, `fromStatus`, `toStatus`, `details` |

## Masters

| Table | Key fields |
| --- | --- |
| `products` | `orgId`, `code`, `name`, `type` (RAW/SEMI/FINISHED/SERVICE), `uom`, `unitCost`, `status` |
| `bomHeaders` | `orgId`, `parentProductId`, `code`, `revision`, `status` (DRAFT/RELEASED/OBSOLETE) |
| `bomItems` | `bomHeaderId`, `componentId`, `qtyPerParent`, `scrapPct`, `altComponentId` |
| `routings` | `orgId`, `productId`, `code`, `revision`, `status` |
| `routingOperations` | `routingId`, `seq`, `name`, `workCenterId`, `machineId`, `setupMinutes`, `cycleMinutes`, rates, `qualityCheckpoint`, `dependsOnSeq` |
| `productionLines` | `orgId`, `siteId`, `code`, `name` |
| `workCenters` | `orgId`, `siteId`, `code`, `name` |
| `machines` | `orgId`, `siteId`, `code`, `name`, `workCenterId`, `status`, `hourlyRate` |
| `warehouses` | `orgId`, `siteId`, `code`, `name` |

## Planning & execution

| Table | Key fields |
| --- | --- |
| `productionPlans` | `orgId`, `siteId`, `productId`, `quantity`, `dueDate`, `priority`, `type`, `status`, `mrpRunId` |
| `mrpRuns` | `orgId`, `siteId`, `productId`, `quantity`, `status` |
| `materialRequirements` | `mrpRunId`, `componentId`, `requiredQty`, `onHand`, `netQty`, `shortage` |
| `workOrders` | `orgId`, `siteId`, `number`, `productId`, `bomHeaderId`+`bomRevision`, `routingId`+`routingRevision`, `quantity`, `status`, `goodQty`/`rejectedQty`/`reworkQty`/`scrapQty`/`completedQty` |
| `workOrderOperations` | `workOrderId`, `seq`, `name`, `workCenterId`, `machineId`, `status`, quantities, hours |
| `productionReports` | `workOrderId`, `operationId`, quantities, `laborHours`, `machineHours`, `reportedBy` |
| `downtimeEvents` | `orgId`, `siteId`, `machineId`, `workOrderId`, `category`, `durationMinutes`, `startAt`, `endAt` |
| `reservations` | `orgId`, `siteId`, `productId`, `qty`, `workOrderId`, `status` (ACTIVE/CONSUMED) |

## Inventory ledger (append-only)

| Table | Key fields |
| --- | --- |
| `stockMovements` | `orgId`, `siteId`, `warehouseId`, `productId`, `type` (IN/OUT), `qty`, `unitCost`, `batchNo`, `refType`, `reason`, `workOrderId`, `balanceAfter` |

`onHand = Σ IN − Σ OUT`; `available = onHand − Σ ACTIVE reservations`. Issues
run inside `withTransaction` and roll back on any error.

## Quality & costing

| Table | Key fields |
| --- | --- |
| `inspectionPlans` | `orgId`, `siteId`, `productId`, `stage`, `parameters[]` (`key`, `target`, `min`, `max`) |
| `inspections` | `planId`, `workOrderId`, `batchNo`, `results[]`, `overall` (PASS/FAIL), `status` |
| `ncrs` | `workOrderId`, `productId`, `defect`, `affectedQty`, `status`, `quarantined`, `disposition` |
| `capas` | `ncrId`, `problem`, `rootCause`, `fiveWhys[]`, `fishbone`, corrective/preventive actions, `status`, `verified` |
| `costSheets` | `workOrderId`, `kind` (ESTIMATE/ACTUAL), `material`, `labor`, `machine`, `overhead`, `total`, `unitCost` |
| `domainEvents` | `type`, `orgId`, `siteId`, `entityType`, `entityId`, `actorId`, `payload`, `at` |

## Integrity rules enforced in code (not just documentation)

- Org isolation: every service call goes through `scopeOrg`; site authorization
  through `assertSiteAccess` (`siteIds` membership).
- Released BOMs are immutable (`BOM_IMMUTABLE`); work orders pin the
  BOM/routing revision they were created from.
- Work-order transitions follow `WO_TRANSITIONS`; release is gated on material
  availability unless an explicit `override` exception is authorised.
- Stock changes only via ledger movements (`receive` / `reserve` / `issue` /
  `adjust` / `transfer`) — never direct quantity edits.
