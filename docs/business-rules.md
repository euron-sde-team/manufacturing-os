# ManufacturingOS — business rules

## Tenancy & authorization
- Super Admin manages organizations, subscriptions and platform monitoring
  only — it is not involved in ordinary production operations.
- Every service enforces org isolation (`scopeOrg`) and site authorization
  (`assertSiteAccess` against `siteIds`); list endpoints filter by the same
  visibility rule.

## BOM & routing
- BOM/routing revisions move DRAFT → RELEASED → OBSOLETE.
- A RELEASED BOM is immutable; corrections require a new revision.
- Work orders pin the specific released BOM and routing revision at creation;
  later revisions never silently change an existing work order.

## Planning & MRP
- Plans explode the released BOM (multi-level, with scrap factor) and net
  requirements against on-hand stock, producing material requirements,
  shortages and a capacity check.

## Work orders
- Lifecycle: `DRAFT → PLANNED → RELEASED → IN_PROGRESS → COMPLETED → CLOSED`
  (with `ON_HOLD` and `CANCELLED` where legal — see `WO_TRANSITIONS` in
  `packages/shared-types`).
- **Release gate**: a work order cannot be released while prerequisites
  (material availability) are unsatisfied, unless an explicitly authorised
  exception workflow permits it (`override: true`, audited).
- Operations run in sequence: a later operation cannot start until the
  previous one completes.
- Quantity reports may not exceed the remaining authorised quantity and
  completed operations cannot accept quantity changes.

## Inventory
- Balances come only from the immutable `stockMovements` ledger. No direct
  quantity edits exist.
- Reserve checks availability (`onHand − active reservations`); issue consumes
  reservations FIFO and runs inside a transaction with rollback on error.
- Adjustments require a reason; transfers post paired OUT/IN movements.

## Quality
- Inspection parameters are evaluated against min/max; any failure fails the
  inspection and auto-creates an NCR.
- NCR dispositions: ACCEPT / REJECT / REWORK / SCRAP / CONDITIONAL_ACCEPT.
- CAPA cannot close without verification.

## Costing & OEE
- Estimates use BOM unit costs + routing labour/machine rates (10% overhead).
- Actuals use issued-material costs and reported labour/machine hours
  (₹500/hr labour, ₹300/hr machine standard rates).
- OEE = availability × performance × quality.
