// Deterministic seed: Alpha Industrial Manufacturing, 2 sites, 5 lines, 12 machines,
// 25 products, released BOM + routing for FG-1001, stock, a released work order and
// a failed inspection with open NCR. Idempotent: re-seeding an existing DB is a no-op.
import { createDb, insert, find } from './store.js';
import { createUser } from './auth.js';
import { ROLES } from '@manufacturing-mes/shared-types';
import { stockOnHand } from './domain.js';

export function seed(db, { force = false } = {}) {
  if (find(db, 'orgs', () => true).length && !force) return db;
  const org = insert(db, 'orgs', { id: 'org_alpha', code: 'ALPHA', name: 'Alpha Industrial Manufacturing', industry: 'Automotive components', currency: 'INR', timezone: 'Asia/Kolkata', fiscalYearStart: '04-01', status: 'ACTIVE' });
  const sub = insert(db, 'subscriptions', { orgId: org.id, plan: 'PROFESSIONAL', status: 'ACTIVE', seats: 50 });
  const pune = insert(db, 'sites', { orgId: org.id, code: 'PUNE', name: 'Pune Factory', address: 'MIDC Bhosari, Pune', status: 'ACTIVE' });
  const nashik = insert(db, 'sites', { orgId: org.id, code: 'NASHIK', name: 'Nashik Factory', address: 'Industrial Area, Nashik', status: 'ACTIVE' });
  const dept = insert(db, 'departments', { orgId: org.id, siteId: pune.id, name: 'Assembly' });
  const lines = [];
  for (const [code, name] of [['L1', 'Assembly Line 1'], ['L2', 'Assembly Line 2'], ['L3', 'Machining Line'], ['L4', 'Packaging Line'], ['L5', 'Nashik Assembly']]) {
    lines.push(insert(db, 'productionLines', { orgId: org.id, siteId: code === 'L5' ? nashik.id : pune.id, code, name }));
  }
  const wcs = [
    insert(db, 'workCenters', { orgId: org.id, siteId: pune.id, code: 'WC-CUT', name: 'Cutting' }),
    insert(db, 'workCenters', { orgId: org.id, siteId: pune.id, code: 'WC-MAC', name: 'Machining' }),
    insert(db, 'workCenters', { orgId: org.id, siteId: pune.id, code: 'WC-WELD', name: 'Welding' }),
    insert(db, 'workCenters', { orgId: org.id, siteId: pune.id, code: 'WC-ASM', name: 'Assembly' }),
    insert(db, 'workCenters', { orgId: org.id, siteId: pune.id, code: 'WC-QC', name: 'Quality Inspection' }),
    insert(db, 'workCenters', { orgId: org.id, siteId: pune.id, code: 'WC-PKG', name: 'Packaging' }),
  ];
  const machines = [];
  for (let i = 0; i < 12; i++) {
    machines.push(insert(db, 'machines', { orgId: org.id, siteId: i < 2 ? nashik.id : pune.id, code: `M-${String(i + 1).padStart(2, '0')}`, name: `Machine ${i + 1}`, workCenterId: wcs[i % wcs.length].id, status: 'IDLE', hourlyRate: 300 }));
  }
  const whPune = insert(db, 'warehouses', { orgId: org.id, siteId: pune.id, code: 'WH-RM', name: 'Raw Material Warehouse' });
  const whFg = insert(db, 'warehouses', { orgId: org.id, siteId: pune.id, code: 'WH-FG', name: 'Finished Goods Warehouse' });
  const whNashik = insert(db, 'warehouses', { orgId: org.id, siteId: nashik.id, code: 'WH-RM-N', name: 'Raw Material Warehouse (Nashik)' });

  const P = (code, name, type, uom, unitCost) => insert(db, 'products', { orgId: org.id, code, name, type, uom, category: type === 'FINISHED' ? 'Assemblies' : 'Materials', status: 'ACTIVE', unitCost, description: `${name} (${code})` });
  const steel = P('RM-STEEL', 'Steel plate', 'RAW', 'kg', 120);
  const rod = P('RM-ROD', 'Metal rod', 'RAW', 'kg', 95);
  const fasteners = P('RM-FAST', 'Fasteners', 'RAW', 'pcs', 4);
  const coating = P('RM-COAT', 'Protective coating', 'RAW', 'L', 450);
  const bracket = P('SF-BRACKET', 'Machined bracket', 'SEMI', 'pcs', 260);
  const fg1001 = P('FG-1001', 'Industrial Assembly A', 'FINISHED', 'pcs', 300);
  const fg1002 = P('FG-1002', 'Industrial Assembly B', 'FINISHED', 'pcs', 420);
  const fg1003 = P('FG-1003', 'Pump Housing', 'FINISHED', 'pcs', 680);
  const fg1004 = P('FG-1004', 'Gearbox Housing', 'FINISHED', 'pcs', 950);
  const fg1005 = P('FG-1005', 'Valve Body', 'FINISHED', 'pcs', 380);
  // 16 more filler products to reach 25 total
  const extras = [['RM-COPPER', 'Copper wire', 'RAW', 'kg', 720], ['RM-ALU', 'Aluminium sheet', 'RAW', 'kg', 310], ['RM-PLASTIC', 'ABS pellets', 'RAW', 'kg', 180], ['RM-BEARING', 'Ball bearing', 'RAW', 'pcs', 65], ['RM-GASKET', 'Rubber gasket', 'RAW', 'pcs', 12], ['SF-HOUSING', 'Cast housing', 'SEMI', 'pcs', 410], ['SF-SHAFT', 'Ground shaft', 'SEMI', 'pcs', 195], ['SF-PLATE', 'Welded plate', 'SEMI', 'pcs', 240], ['FG-1006', 'Motor Mount', 'FINISHED', 'pcs', 510], ['FG-1007', 'Filter Assembly', 'FINISHED', 'pcs', 290], ['FG-1008', 'Coupling Unit', 'FINISHED', 'pcs', 640], ['FG-1009', 'Brake Caliper', 'FINISHED', 'pcs', 1180], ['FG-1010', 'Exhaust Manifold', 'FINISHED', 'pcs', 840], ['FG-1011', 'Radiator Core', 'FINISHED', 'pcs', 720], ['FG-1012', 'Steering Rack', 'FINISHED', 'pcs', 1320]];
  for (const [c, n, t, u, cost] of extras) P(c, n, t, u, cost);

  const bom = insert(db, 'bomHeaders', { orgId: org.id, siteId: pune.id, parentProductId: fg1001.id, code: 'BOM-FG1001', revision: '1.0', status: 'RELEASED', effectiveFrom: '2026-01-01' });
  insert(db, 'bomItems', { orgId: org.id, bomHeaderId: bom.id, componentId: steel.id, componentCode: steel.code, qtyPerParent: 2, scrapPct: 2 });
  insert(db, 'bomItems', { orgId: org.id, bomHeaderId: bom.id, componentId: rod.id, componentCode: rod.code, qtyPerParent: 1, scrapPct: 1 });
  insert(db, 'bomItems', { orgId: org.id, bomHeaderId: bom.id, componentId: fasteners.id, componentCode: fasteners.code, qtyPerParent: 8, scrapPct: 0 });
  insert(db, 'bomItems', { orgId: org.id, bomHeaderId: bom.id, componentId: coating.id, componentCode: coating.code, qtyPerParent: 0.2, scrapPct: 0 });
  insert(db, 'bomItems', { orgId: org.id, bomHeaderId: bom.id, componentId: bracket.id, componentCode: bracket.code, qtyPerParent: 1, scrapPct: 0 });
  const bomDraft = insert(db, 'bomHeaders', { orgId: org.id, siteId: pune.id, parentProductId: fg1002.id, code: 'BOM-FG1002', revision: '1.0', status: 'DRAFT' });
  insert(db, 'bomItems', { orgId: org.id, bomHeaderId: bomDraft.id, componentId: steel.id, componentCode: steel.code, qtyPerParent: 3, scrapPct: 2 });

  const routing = insert(db, 'routings', { orgId: org.id, siteId: pune.id, productId: fg1001.id, code: 'RT-FG1001', revision: '1.0', status: 'RELEASED' });
  const ops = [
    [1, 'Cutting', wcs[0], machines[0], 30, 4, 500, 300, false, null],
    [2, 'Machining', wcs[1], machines[1], 45, 8, 500, 300, false, 1],
    [3, 'Welding', wcs[2], machines[2], 20, 6, 500, 300, false, 2],
    [4, 'Assembly', wcs[3], machines[3], 15, 5, 500, 300, true, 3],
    [5, 'Quality Inspection', wcs[4], machines[4], 5, 2, 500, 300, true, 4],
    [6, 'Packaging', wcs[5], machines[5], 10, 1, 500, 300, false, 5],
  ];
  for (const [seq, name, wc, m, setup, cycle, lr, mr, qc, dep] of ops) {
    insert(db, 'routingOperations', { orgId: org.id, routingId: routing.id, seq, name, workCenterId: wc.id, machineId: m.id, setupMinutes: setup, cycleMinutes: cycle, laborRatePerHour: lr, machineRatePerHour: mr, qualityCheckpoint: qc, dependsOnSeq: dep });
  }

  // Stock: steel 1200 kg, rod 1400 kg, fasteners 5000 pcs, coating 400 L, bracket 200 pcs
  const seedStock = (product, qty, wh) => insert(db, 'stockMovements', { orgId: org.id, siteId: wh.siteId, warehouseId: wh.id, productId: product.id, type: 'IN', qty, batchNo: `BATCH-${product.code}-001`, reason: 'Initial seed receipt', refType: 'SEED', balanceAfter: stockOnHand(db, org.id, product.id, wh.siteId) + qty });
  seedStock(steel, 1200, whPune); seedStock(rod, 1400, whPune); seedStock(fasteners, 5000, whPune); seedStock(coating, 400, whPune); seedStock(bracket, 200, whPune);
  seedStock(steel, 300, whNashik);

  const plan = insert(db, 'productionPlans', { orgId: org.id, siteId: pune.id, productId: fg1001.id, quantity: 1000, dueDate: '2026-12-31', priority: 'HIGH', type: 'MAKE_TO_STOCK', status: 'MRP_RUN' });
  const wo = insert(db, 'workOrders', { orgId: org.id, siteId: pune.id, number: 'WO-5001', productId: fg1001.id, productCode: fg1001.code, bomHeaderId: bom.id, bomRevision: '1.0', routingId: routing.id, routingRevision: '1.0', quantity: 100, priority: 'HIGH', status: 'RELEASED', goodQty: 0, rejectedQty: 0, reworkQty: 0, scrapQty: 0, completedQty: 0 });
  for (const [seq, name, wc, m] of ops) insert(db, 'workOrderOperations', { orgId: org.id, siteId: pune.id, workOrderId: wo.id, seq, name, workCenterId: wc.id, machineId: m.id, setupMinutes: 0, cycleMinutes: 0, status: 'PENDING', goodQty: 0, rejectedQty: 0, reworkQty: 0, scrapQty: 0, laborHours: 0, machineHours: 0 });
  const inspectionPlan = insert(db, 'inspectionPlans', { orgId: org.id, siteId: pune.id, productId: fg1001.id, name: 'FG-1001 final inspection', stage: 'FINAL', status: 'ACTIVE', parameters: [
    { key: 'length', label: 'Length', unit: 'mm', target: 100, min: 99, max: 101 },
    { key: 'weight', label: 'Weight', unit: 'g', target: 500, min: 490, max: 510 },
    { key: 'hole_diameter', label: 'Hole diameter', unit: 'mm', target: 10, min: 9.9, max: 10.1 },
  ] });
  insert(db, 'inspections', { orgId: org.id, siteId: pune.id, planId: inspectionPlan.id, workOrderId: wo.id, batchNo: 'LOT-2026-12', results: [
    { key: 'length', value: 100.2, result: 'PASS', reason: 'Within acceptance range' },
    { key: 'weight', value: 485, result: 'FAIL', reason: '485 below minimum 490' },
    { key: 'hole_diameter', value: 10.0, result: 'PASS', reason: 'Within acceptance range' },
  ], overall: 'FAIL', status: 'FAILED', inspectedBy: 'seed' });
  insert(db, 'ncrs', { orgId: org.id, siteId: pune.id, workOrderId: wo.id, productId: fg1001.id, defect: 'Weight below specification (485 g vs 490-510 g)', affectedQty: 20, status: 'OPEN', quarantined: true, disposition: null, createdBy: 'seed' });

  const users = [
    ['superadmin@manufacturingos.local', 'SuperAdmin@123', 'Platform Admin', ROLES.SUPER_ADMIN, null, []],
    ['admin@alpha.local', 'Alpha@123', 'Alpha Admin', ROLES.ORG_ADMIN, org.id, []],
    ['manager@alpha.local', 'Manager@123', 'Pune Site Manager', ROLES.SITE_MANAGER, org.id, [pune.id]],
    ['planner@alpha.local', 'Planner@123', 'Production Planner', ROLES.PRODUCTION_PLANNER, org.id, [pune.id]],
    ['operator@alpha.local', 'Operator@123', 'Shop-floor Operator', ROLES.OPERATOR, org.id, [pune.id]],
    ['quality@alpha.local', 'Quality@123', 'Quality Inspector', ROLES.QUALITY_INSPECTOR, org.id, [pune.id]],
    ['store@alpha.local', 'Store@123', 'Storekeeper', ROLES.STOREKEEPER, org.id, [pune.id]],
    ['nashik@alpha.local', 'Nashik@123', 'Nashik Site Manager', ROLES.SITE_MANAGER, org.id, [nashik.id]],
  ];
  for (const [email, pw, name, role, oid, sites] of users) createUser(db, { email, password: pw, name, role, orgId: oid, siteIds: sites });
  return db;
}
