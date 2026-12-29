import { Prisma } from '@prisma/client';
import { ROLES } from '@mos/shared';
import { WorkOrdersService, computeOee } from './work-orders.service';

const manager = { id: 'u1', email: 'manager@alpha.local', name: 'Manager', role: ROLES.SITE_MANAGER, orgId: 'org_alpha', siteIds: ['site_pune'], active: true };
const D = (n: number) => new Prisma.Decimal(n);

function makeFake() {
  const workOrders: Array<Record<string, unknown>> = [];
  const operations: Array<Record<string, unknown>> = [];
  const reports: Array<Record<string, unknown>> = [];
  let woSeq = 0;
  const prisma = {
    product: {
      findUnique: jest.fn(async () => ({ id: 'fg1', orgId: 'org_alpha', siteId: 'site_pune', code: 'FG-1' })),
    },
    bomHeader: {
      findFirst: jest.fn(async () => ({ id: 'bom1', orgId: 'org_alpha', parentProductId: 'fg1', code: 'BOM-1', revision: '1.0', status: 'RELEASED' })),
      findUnique: jest.fn(async () => ({ id: 'bom1', orgId: 'org_alpha', parentProductId: 'fg1', code: 'BOM-1', revision: '1.0', status: 'RELEASED' })),
    },
    routing: {
      findFirst: jest.fn(async () => ({ id: 'rt1', orgId: 'org_alpha', productId: 'fg1', code: 'RT-1', revision: '1.0', status: 'RELEASED' })),
      findUnique: jest.fn(async () => ({ id: 'rt1', orgId: 'org_alpha', productId: 'fg1', code: 'RT-1', revision: '1.0', status: 'RELEASED' })),
    },
    routingOperation: {
      findMany: jest.fn(async () => [
        { id: 'ro1', routingId: 'rt1', seq: 1, name: 'Cut', workCenterId: 'wc1', machineId: 'm1', setupMinutes: D(30), cycleMinutes: D(5) },
        { id: 'ro2', routingId: 'rt1', seq: 2, name: 'Assemble', workCenterId: 'wc1', machineId: 'm1', setupMinutes: D(15), cycleMinutes: D(4) },
      ]),
    },
    workOrder: {
      findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `wo${++woSeq}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        workOrders.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => workOrders.find((w) => w.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = workOrders.find((w) => w.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    workOrderOperation: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          status: 'PENDING',
          goodQty: D(0),
          rejectedQty: D(0),
          reworkQty: D(0),
          scrapQty: D(0),
          laborHours: D(0),
          machineHours: D(0),
          id: `op${operations.length + 1}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        operations.push(row);
        return row;
      }),
      findFirst: jest.fn(async ({ where }: { where: { workOrderId: string; seq?: number | { lt: number } } }) => {
        const matches = operations.filter((o) => {
          if (o.workOrderId !== where.workOrderId) return false;
          if (typeof where.seq === 'number') return o.seq === where.seq;
          if (where.seq && typeof where.seq === 'object') return (o.seq as number) < where.seq.lt;
          return true;
        });
        return matches.sort((a, b) => (b.seq as number) - (a.seq as number))[0] ?? null;
      }),
      findMany: jest.fn(async ({ where }: { where: { workOrderId: string } }) =>
        operations.filter((o) => o.workOrderId === where.workOrderId).sort((a, b) => (a.seq as number) - (b.seq as number)),
      ),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = operations.find((o) => o.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    productionReport: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `pr${reports.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        reports.push(row);
        return row;
      }),
    },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  const inventory = {
    assertReleaseStock: jest.fn(async () => undefined),
    explodeBom: jest.fn(async () => []),
    reserveStock: jest.fn(async () => ({})),
  };
  const events = { emit: jest.fn(async () => undefined) };
  return { prisma, inventory, events, workOrders, operations, reports };
}

describe('WorkOrdersService', () => {
  it('create pins released BOM/routing revisions and copies routing operations', async () => {
    const { prisma, inventory, events, operations } = makeFake();
    const svc = new WorkOrdersService(prisma as never, inventory as never, events as never);
    const wo = await svc.createWorkOrder(manager, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: 10 } as never);
    expect(wo.number).toBe('WO-5001');
    expect(wo.bomRevision).toBe('1.0');
    expect(wo.routingRevision).toBe('1.0');
    expect(wo.status).toBe('DRAFT');
    expect(operations).toHaveLength(2);
  });

  it('transition enforces WO_TRANSITIONS (DRAFT -> RELEASED is refused)', async () => {
    const { prisma, inventory, events } = makeFake();
    const svc = new WorkOrdersService(prisma as never, inventory as never, events as never);
    const wo = await svc.createWorkOrder(manager, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: 10 } as never);
    await expect(svc.transitionWorkOrder(manager, wo.id, 'RELEASED')).rejects.toMatchObject({ status: 409 });
  });

  it('release gate checks stock unless override is set', async () => {
    const { prisma, inventory, events } = makeFake();
    inventory.assertReleaseStock.mockRejectedValueOnce(Object.assign(new Error('short'), { status: 422 }));
    const svc = new WorkOrdersService(prisma as never, inventory as never, events as never);
    const wo = await svc.createWorkOrder(manager, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: 10 } as never);
    await svc.transitionWorkOrder(manager, wo.id, 'PLANNED');
    await expect(svc.transitionWorkOrder(manager, wo.id, 'RELEASED')).rejects.toMatchObject({ status: 422 });
    const released = await svc.transitionWorkOrder(manager, wo.id, 'RELEASED', { override: true });
    expect(released.status).toBe('RELEASED');
  });

  it('startOperation enforces predecessor completion and flips RELEASED to IN_PROGRESS', async () => {
    const { prisma, inventory, events } = makeFake();
    const svc = new WorkOrdersService(prisma as never, inventory as never, events as never);
    const wo = await svc.createWorkOrder(manager, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: 10 } as never);
    await svc.transitionWorkOrder(manager, wo.id, 'PLANNED');
    await svc.transitionWorkOrder(manager, wo.id, 'RELEASED');
    await expect(svc.startOperation(manager, wo.id, 2)).rejects.toMatchObject({ status: 409 });
    const op = await svc.startOperation(manager, wo.id, 1);
    expect(op.status).toBe('RUNNING');
    const stored = (prisma as never as { workOrder: { findUnique: jest.Mock } }).workOrder.findUnique({ where: { id: wo.id } });
    await expect(stored).resolves.toMatchObject({ status: 'IN_PROGRESS' });
  });

  it('reportProduction caps at remaining authorized quantity and accumulates totals', async () => {
    const { prisma, inventory, events } = makeFake();
    const svc = new WorkOrdersService(prisma as never, inventory as never, events as never);
    const wo = await svc.createWorkOrder(manager, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: 10 } as never);
    await svc.transitionWorkOrder(manager, wo.id, 'PLANNED');
    await svc.transitionWorkOrder(manager, wo.id, 'RELEASED');
    await svc.startOperation(manager, wo.id, 1);
    await expect(
      svc.reportProduction(manager, wo.id, { seq: 1, goodQty: 11 } as never),
    ).rejects.toMatchObject({ status: 422 });
    const { workOrder } = await svc.reportProduction(manager, wo.id, { seq: 1, goodQty: 6, rejectedQty: 1, laborHours: 2 } as never);
    expect(workOrder.goodQty).toBe(6);
    expect(workOrder.completedQty).toBe(7);
  });

  it('emits work_order.created, work_order.transitioned and production.reported events', async () => {
    const { prisma, inventory, events } = makeFake();
    const svc = new WorkOrdersService(prisma as never, inventory as never, events as never);
    const wo = await svc.createWorkOrder(manager, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: 10 } as never);
    expect(events.emit).toHaveBeenCalledWith(manager, expect.objectContaining({ type: 'work_order.created', entityId: wo.id }));
    await svc.transitionWorkOrder(manager, wo.id, 'PLANNED');
    expect(events.emit).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ type: 'work_order.transitioned', payload: expect.objectContaining({ from: 'DRAFT', to: 'PLANNED' }) }),
    );
    await svc.transitionWorkOrder(manager, wo.id, 'RELEASED');
    await svc.startOperation(manager, wo.id, 1);
    await svc.reportProduction(manager, wo.id, { seq: 1, goodQty: 2 } as never);
    expect(events.emit).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ type: 'production.reported', entityId: wo.id }),
    );
  });

  it('computeOee multiplies availability x performance x quality', () => {
    const r = computeOee({ plannedMinutes: 480, runtimeMinutes: 480, downtimeMinutes: 48, idealCycleMinutes: 2, goodQty: 90, totalQty: 100 });
    expect(r.availability).toBe(90);
    expect(r.performance).toBe(41.67);
    expect(r.quality).toBe(90);
    expect(r.oee).toBe(33.75);
  });
});
