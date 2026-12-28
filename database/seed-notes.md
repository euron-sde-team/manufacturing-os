# Seed data

`apps/api/src/seed.js` seeds deterministically on first boot (idempotent — a
no-op when `orgs` is non-empty):

- **Org**: Alpha Industrial Manufacturing (`org_alpha`, PROFESSIONAL plan)
- **Sites**: Pune (`PUNE`) and Nashik (`NASHIK`)
- **Capacity**: 5 production lines, 6 work centres, 12 machines, 3 warehouses
- **Products**: 25 (raw materials, semi-finished, finished goods)
- **BOM/routing**: released revision 1.0 for `FG-1001` (5 components, 6
  operations); a draft BOM for `FG-1002`
- **Stock**: steel 1200 kg (Pune) + 300 kg (Nashik), rod 1400 kg, fasteners
  5000 pcs, coating 400 L, brackets 200 pcs — as ledger movements
- **Execution state**: released work order `WO-5001` (FG-1001, qty 100), a
  failed final inspection and an open NCR for weight below specification

Demo logins (passwords in `seed.js`, change before any real use):

| Email | Role |
| --- | --- |
| `superadmin@manufacturingos.local` | SUPER_ADMIN |
| `admin@alpha.local` | ORG_ADMIN |
| `manager@alpha.local` | SITE_MANAGER (Pune) |
| `planner@alpha.local` | PRODUCTION_PLANNER (Pune) |
| `operator@alpha.local` | OPERATOR (Pune) |
| `quality@alpha.local` | QUALITY_INSPECTOR (Pune) |
| `store@alpha.local` | STOREKEEPER (Pune) |
| `nashik@alpha.local` | SITE_MANAGER (Nashik) |
