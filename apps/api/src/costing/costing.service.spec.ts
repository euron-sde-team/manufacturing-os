import { Prisma } from '@prisma/client';
import { ROLES } from '@mos/shared';
import { CostingService } from './costing.service';

const accountant = { id: 'ca1', email: 'cost@alpha.local', name: 'Cost Accountant', role: ROLES.COST_ACCOUNTANT, orgId: 'org_alpha', siteIds: ['site_pune'], active: true };
const manager = { ...accountant, id: 'u1', role: ROLES.SITE_MANAGER };
const D = (n: number) => new Prisma.Decimal(n);

function makeFake() {
  const sheets: Array<Record<string, unknown>> = [];
  const prisma = {
    workOrder: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        where.id === 'wo1'
          ? { id: 'wo1', orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: D(10), status: 'RELEASED' }
          : null,
      ),
    },
    bomHeader: {
      findFirst: jest.fn(async () => ({ id: 'bom1', parentProductId: 'fg1', status: 'RELEASED' })),
    },
    bomItem: {
      findMany: jest.fn(async () => [{ componentId: 'rm1', qtyPerParent: D(2), scrapPct: D(10) }]),
    },
    routing: {
      findFirst: jest.fn(async () => ({ id: 'rt1', productId: 'fg1', status: 'RELEASED' })),
    },
    routingOperation: {
      findMany: jest.fn(async () => [
        { laborRatePerHour: D(100), machineRatePerHour: D(200), cycleMinutes: D(6), setupMinutes: D(60) },
      ]),
    },
    product: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        where.id === 'rm1' ? { id: 'rm1', unitCost: D(50) } : null,
      ),
    },
    stockMovement: {
      findMany: jest.fn(async () => [{ qty: D(20), unitCost: D(50) }]),
    },
    productionReport: {
      findMany: jest.fn(async () => [{ laborHours: D(2), machineHours: D(1), scrapQty: D(1), goodQty: D(9) }]),
    },
    costSheet: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `cs${sheets.length + 1}`, approvedBy: null, approvedAt: null, ...data, createdAt: new Date(), updatedAt: new Date() };
        sheets.push(row);
        return row;
      }),
      findFirst: jest.fn(async () => sheets.find((s) => s.type === 'ESTIMATE') ?? null),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => sheets.find((s) => s.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = sheets.find((s) => s.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      findMany: jest.fn(async () => sheets),
    },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  return { prisma, sheets };
}

describe('CostingService', () => {
  it('estimate uses BOM unit costs with scrap allowance plus routing rates, 10% overhead', async () => {
    const { prisma } = makeFake();
    const svc = new CostingService(prisma as never);
    const sheet = await svc.estimateWorkOrderCost(accountant, 'wo1');
    // material: 50 * 2 * 1.1 * 10 = 1100; hours: (6*10 + 60)/60 = 2 -> labor 200, machine 400
    expect(sheet.material).toBe(1100);
    expect(sheet.labor).toBe(200);
    expect(sheet.machine).toBe(400);
    expect(sheet.overhead).toBe(170);
    expect(sheet.total).toBe(1870);
    expect(sheet.unitCost).toBe(187);
  });

  it('actual uses OUT movements and standard rates, variance vs the estimate', async () => {
    const { prisma } = makeFake();
    const svc = new CostingService(prisma as never);
    await svc.estimateWorkOrderCost(accountant, 'wo1');
    const actual = await svc.calculateWorkOrderCost(accountant, 'wo1');
    // material 20*50=1000; labor 2*500=1000; machine 1*300=300; overhead 230; total 2530
    expect(actual.material).toBe(1000);
    expect(actual.labor).toBe(1000);
    expect(actual.machine).toBe(300);
    expect(actual.total).toBe(2530);
    expect(actual.goodQty).toBe(9);
    expect(actual.variance).toMatchObject({ total: 660, material: -100 });
  });

  it('approval requires cost-accountant/org-admin and happens only once', async () => {
    const { prisma, sheets } = makeFake();
    const svc = new CostingService(prisma as never);
    const sheet = await svc.estimateWorkOrderCost(accountant, 'wo1');
    await expect(svc.approveCost(manager, sheet.id as string)).rejects.toMatchObject({ status: 403 });
    const approved = await svc.approveCost(accountant, sheet.id as string);
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedBy).toBe('ca1');
    await expect(svc.approveCost(accountant, sheet.id as string)).rejects.toMatchObject({ status: 409 });
    expect(sheets).toHaveLength(1);
  });
});
