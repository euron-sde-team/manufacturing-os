// Deterministic demo seed for ManufacturingOS v2, ported from
// apps/api/src/seed.js. Idempotent: re-running is a no-op when the
// organization already exists. Passwords are bcrypt-hashed.
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const BCRYPT_COST = 10;

async function hash(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function seedDatabase(db: PrismaClient = prisma): Promise<void> {
  const existing = await db.organization.findFirst();
  if (existing) return;

  const org = await db.organization.create({
    data: {
      id: 'org_alpha',
      code: 'ALPHA',
      name: 'Alpha Industrial Manufacturing',
      industry: 'Automotive components',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
    },
  });
  await db.subscription.create({
    data: { orgId: org.id, plan: 'PROFESSIONAL', status: 'ACTIVE', seats: 50 },
  });
  const pune = await db.site.create({
    data: { orgId: org.id, code: 'PUNE', name: 'Pune Factory', address: 'MIDC Bhosari, Pune', status: 'ACTIVE' },
  });
  const nashik = await db.site.create({
    data: { orgId: org.id, code: 'NASHIK', name: 'Nashik Factory', address: 'Industrial Area, Nashik', status: 'ACTIVE' },
  });
  await db.department.create({ data: { orgId: org.id, siteId: pune.id, name: 'Assembly' } });
  for (const [code, name] of [
    ['L1', 'Assembly Line 1'],
    ['L2', 'Assembly Line 2'],
    ['L3', 'Machining Line'],
    ['L4', 'Packaging Line'],
    ['L5', 'Nashik Assembly'],
  ] as const) {
    await db.productionLine.create({
      data: { orgId: org.id, siteId: code === 'L5' ? nashik.id : pune.id, code, name },
    });
  }
  const workCenters: Awaited<ReturnType<typeof db.workCenter.create>>[] = [];
  for (const [code, name] of [
    ['WC-CUT', 'Cutting'],
    ['WC-MAC', 'Machining'],
    ['WC-WELD', 'Welding'],
    ['WC-ASM', 'Assembly'],
    ['WC-QC', 'Quality Inspection'],
    ['WC-PKG', 'Packaging'],
  ] as const) {
    workCenters.push(
      await db.workCenter.create({ data: { orgId: org.id, siteId: pune.id, code, name } }),
    );
  }
  const machines: Awaited<ReturnType<typeof db.machine.create>>[] = [];
  for (let i = 0; i < 12; i++) {
    machines.push(
      await db.machine.create({
        data: {
          orgId: org.id,
          siteId: i < 2 ? nashik.id : pune.id,
          code: `M-${String(i + 1).padStart(2, '0')}`,
          name: `Machine ${i + 1}`,
          workCenterId: workCenters[i % workCenters.length].id,
          status: 'IDLE',
          hourlyRate: 300,
        },
      }),
    );
  }
  const whPune = await db.warehouse.create({
    data: { orgId: org.id, siteId: pune.id, code: 'WH-RM', name: 'Raw Material Warehouse' },
  });
  const whFg = await db.warehouse.create({
    data: { orgId: org.id, siteId: pune.id, code: 'WH-FG', name: 'Finished Goods Warehouse' },
  });
  const whNashik = await db.warehouse.create({
    data: { orgId: org.id, siteId: nashik.id, code: 'WH-RM-N', name: 'Raw Material Warehouse (Nashik)' },
  });

  type ProductRow = Awaited<ReturnType<typeof db.product.create>>;
  const P = async (
    code: string,
    name: string,
    type: 'RAW' | 'SEMI' | 'FINISHED',
    uom: string,
    unitCost: number,
  ): Promise<ProductRow> =>
    db.product.create({
      data: {
        orgId: org.id,
        code,
        name,
        type,
        uom,
        category: type === 'FINISHED' ? 'Assemblies' : 'Materials',
        status: 'ACTIVE',
        unitCost,
        description: `${name} (${code})`,
      },
    });
  const steel = await P('RM-STEEL', 'Steel plate', 'RAW', 'kg', 120);
  const rod = await P('RM-ROD', 'Metal rod', 'RAW', 'kg', 95);
  const fasteners = await P('RM-FAST', 'Fasteners', 'RAW', 'pcs', 4);
  const coating = await P('RM-COAT', 'Protective coating', 'RAW', 'L', 450);
  const bracket = await P('SF-BRACKET', 'Machined bracket', 'SEMI', 'pcs', 260);
  const fg1001 = await P('FG-1001', 'Industrial Assembly A', 'FINISHED', 'pcs', 300);
  const fg1002 = await P('FG-1002', 'Industrial Assembly B', 'FINISHED', 'pcs', 420);
  const fg1003 = await P('FG-1003', 'Pump Housing', 'FINISHED', 'pcs', 680);
  const fg1004 = await P('FG-1004', 'Gearbox Housing', 'FINISHED', 'pcs', 950);
  const fg1005 = await P('FG-1005', 'Valve Body', 'FINISHED', 'pcs', 380);
  const extras: Array<[string, string, 'RAW' | 'SEMI' | 'FINISHED', string, number]> = [
    ['RM-COPPER', 'Copper wire', 'RAW', 'kg', 720],
    ['RM-ALU', 'Aluminium sheet', 'RAW', 'kg', 310],
    ['RM-PLASTIC', 'ABS pellets', 'RAW', 'kg', 180],
    ['RM-BEARING', 'Ball bearing', 'RAW', 'pcs', 65],
    ['RM-GASKET', 'Rubber gasket', 'RAW', 'pcs', 12],
    ['SF-HOUSING', 'Cast housing', 'SEMI', 'pcs', 410],
    ['SF-SHAFT', 'Ground shaft', 'SEMI', 'pcs', 195],
    ['SF-PLATE', 'Welded plate', 'SEMI', 'pcs', 240],
    ['FG-1006', 'Motor Mount', 'FINISHED', 'pcs', 510],
    ['FG-1007', 'Filter Assembly', 'FINISHED', 'pcs', 290],
    ['FG-1008', 'Coupling Unit', 'FINISHED', 'pcs', 640],
    ['FG-1009', 'Brake Caliper', 'FINISHED', 'pcs', 1180],
    ['FG-1010', 'Exhaust Manifold', 'FINISHED', 'pcs', 840],
    ['FG-1011', 'Radiator Core', 'FINISHED', 'pcs', 720],
    ['FG-1012', 'Steering Rack', 'FINISHED', 'pcs', 1320],
  ];
  for (const [c, n, t, u, cost] of extras) await P(c, n, t, u, cost);

  const bom = await db.bomHeader.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      parentProductId: fg1001.id,
      code: 'BOM-FG1001',
      revision: '1.0',
      status: 'RELEASED',
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    },
  });
  const bomItems: Array<[ProductRow, number, number]> = [
    [steel, 2, 2],
    [rod, 1, 1],
    [fasteners, 8, 0],
    [coating, 0.2, 0],
    [bracket, 1, 0],
  ];
  for (const [component, qtyPerParent, scrapPct] of bomItems) {
    await db.bomItem.create({
      data: {
        orgId: org.id,
        bomHeaderId: bom.id,
        componentId: component.id,
        componentCode: component.code,
        qtyPerParent,
        scrapPct,
      },
    });
  }
  const bomDraft = await db.bomHeader.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      parentProductId: fg1002.id,
      code: 'BOM-FG1002',
      revision: '1.0',
      status: 'DRAFT',
    },
  });
  await db.bomItem.create({
    data: {
      orgId: org.id,
      bomHeaderId: bomDraft.id,
      componentId: steel.id,
      componentCode: steel.code,
      qtyPerParent: 3,
      scrapPct: 2,
    },
  });

  const routing = await db.routing.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      productId: fg1001.id,
      code: 'RT-FG1001',
      revision: '1.0',
      status: 'RELEASED',
    },
  });
  const ops: Array<[number, string, typeof workCenters[number], typeof machines[number], number, number, number, number, boolean, number | null]> = [
    [1, 'Cutting', workCenters[0], machines[0], 30, 4, 500, 300, false, null],
    [2, 'Machining', workCenters[1], machines[1], 45, 8, 500, 300, false, 1],
    [3, 'Welding', workCenters[2], machines[2], 20, 6, 500, 300, false, 2],
    [4, 'Assembly', workCenters[3], machines[3], 15, 5, 500, 300, true, 3],
    [5, 'Quality Inspection', workCenters[4], machines[4], 5, 2, 500, 300, true, 4],
    [6, 'Packaging', workCenters[5], machines[5], 10, 1, 500, 300, false, 5],
  ];
  for (const [seq, name, wc, m, setup, cycle, lr, mr, qc, dep] of ops) {
    await db.routingOperation.create({
      data: {
        orgId: org.id,
        routingId: routing.id,
        seq,
        name,
        workCenterId: wc.id,
        machineId: m.id,
        setupMinutes: setup,
        cycleMinutes: cycle,
        laborRatePerHour: lr,
        machineRatePerHour: mr,
        qualityCheckpoint: qc,
        dependsOnSeq: dep,
      },
    });
  }

  // Stock via the immutable ledger only. balanceAfter is the running sum
  // per (org, product, site) in seed order, mirroring the v1 seed.
  const balances = new Map<string, number>();
  const seedStock = async (
    product: ProductRow,
    qty: number,
    wh: typeof whPune,
  ) => {
    const key = `${org.id}:${product.id}:${wh.siteId}`;
    const next = (balances.get(key) ?? 0) + qty;
    balances.set(key, next);
    await db.stockMovement.create({
      data: {
        orgId: org.id,
        siteId: wh.siteId,
        warehouseId: wh.id,
        productId: product.id,
        type: 'IN',
        qty,
        batchNo: `BATCH-${product.code}-001`,
        reason: 'Initial seed receipt',
        refType: 'SEED',
        balanceAfter: next,
      },
    });
  };
  await seedStock(steel, 1200, whPune);
  await seedStock(rod, 1400, whPune);
  await seedStock(fasteners, 5000, whPune);
  await seedStock(coating, 400, whPune);
  await seedStock(bracket, 200, whPune);
  await seedStock(steel, 300, whNashik);

  await db.productionPlan.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      productId: fg1001.id,
      quantity: 1000,
      dueDate: new Date('2026-12-31T00:00:00.000Z'),
      priority: 'HIGH',
      type: 'MAKE_TO_STOCK',
      status: 'MRP_RUN',
    },
  });
  const wo = await db.workOrder.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      number: 'WO-5001',
      productId: fg1001.id,
      productCode: fg1001.code,
      bomHeaderId: bom.id,
      bomRevision: '1.0',
      routingId: routing.id,
      routingRevision: '1.0',
      quantity: 100,
      priority: 'HIGH',
      status: 'RELEASED',
      goodQty: 0,
      rejectedQty: 0,
      reworkQty: 0,
      scrapQty: 0,
      completedQty: 0,
    },
  });
  for (const [seq, name, wc, m] of ops) {
    await db.workOrderOperation.create({
      data: {
        orgId: org.id,
        siteId: pune.id,
        workOrderId: wo.id,
        seq,
        name,
        workCenterId: wc.id,
        machineId: m.id,
        setupMinutes: 0,
        cycleMinutes: 0,
        status: 'PENDING',
        goodQty: 0,
        rejectedQty: 0,
        reworkQty: 0,
        scrapQty: 0,
        laborHours: 0,
        machineHours: 0,
      },
    });
  }
  const inspectionPlan = await db.inspectionPlan.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      productId: fg1001.id,
      name: 'FG-1001 final inspection',
      stage: 'FINAL',
      status: 'ACTIVE',
      parameters: [
        { key: 'length', label: 'Length', unit: 'mm', target: 100, min: 99, max: 101 },
        { key: 'weight', label: 'Weight', unit: 'g', target: 500, min: 490, max: 510 },
        { key: 'hole_diameter', label: 'Hole diameter', unit: 'mm', target: 10, min: 9.9, max: 10.1 },
      ],
    },
  });
  await db.inspection.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      planId: inspectionPlan.id,
      workOrderId: wo.id,
      batchNo: 'LOT-2026-12',
      results: [
        { key: 'length', value: 100.2, result: 'PASS', reason: 'Within acceptance range' },
        { key: 'weight', value: 485, result: 'FAIL', reason: '485 below minimum 490' },
        { key: 'hole_diameter', value: 10.0, result: 'PASS', reason: 'Within acceptance range' },
      ],
      overall: 'FAIL',
      status: 'FAILED',
      inspectedBy: 'seed',
    },
  });
  await db.ncr.create({
    data: {
      orgId: org.id,
      siteId: pune.id,
      workOrderId: wo.id,
      productId: fg1001.id,
      defect: 'Weight below specification (485 g vs 490-510 g)',
      affectedQty: 20,
      status: 'OPEN',
      quarantined: true,
      disposition: null,
      createdBy: 'seed',
    },
  });

  const users: Array<[string, string, string, string, string | null, string[]]> = [
    ['superadmin@manufacturingos.local', 'SuperAdmin@123', 'Platform Admin', 'SUPER_ADMIN', null, []],
    ['admin@alpha.local', 'Alpha@123', 'Alpha Admin', 'ORG_ADMIN', org.id, []],
    ['manager@alpha.local', 'Manager@123', 'Pune Site Manager', 'SITE_MANAGER', org.id, [pune.id]],
    ['planner@alpha.local', 'Planner@123', 'Production Planner', 'PRODUCTION_PLANNER', org.id, [pune.id]],
    ['operator@alpha.local', 'Operator@123', 'Shop-floor Operator', 'OPERATOR', org.id, [pune.id]],
    ['quality@alpha.local', 'Quality@123', 'Quality Inspector', 'QUALITY_INSPECTOR', org.id, [pune.id]],
    ['store@alpha.local', 'Store@123', 'Storekeeper', 'STOREKEEPER', org.id, [pune.id]],
    ['nashik@alpha.local', 'Nashik@123', 'Nashik Site Manager', 'SITE_MANAGER', org.id, [nashik.id]],
  ];
  for (const [email, pw, name, role, oid, sites] of users) {
    await db.user.create({
      data: {
        email,
        passwordHash: await hash(pw),
        name,
        role: role as never,
        orgId: oid,
        siteIds: sites,
        active: true,
      },
    });
  }
}

if (require.main === module) {
  seedDatabase()
    .then(() => prisma.$disconnect())
    .catch(async (err) => {
      console.error(err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
