import { Prisma } from '@prisma/client';
import { ROLES } from '@mos/shared';
import { InventoryService } from './inventory.service';

const store = { id: 'u1', email: 'store@alpha.local', name: 'Store', role: ROLES.STOREKEEPER, orgId: 'org_alpha', siteIds: ['site_pune'], active: true };

const D = (n: number) => new Prisma.Decimal(n);

// Fake Prisma: in-memory ledger + reservations, enough for the service paths.
function makeFake() {
  const movements: Array<Record<string, unknown>> = [];
  const reservations: Array<Record<string, unknown>> = [];
  const products = [{ id: 'p1', orgId: 'org_alpha', siteId: 'site_pune', code: 'RM-1', unitCost: D(10) }];
  const prisma = {
    stockMovement: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `m${movements.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        movements.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = movements.find((m) => m.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
        movements.filter((m) => m.orgId === where.orgId && m.productId === where.productId && (!where.siteId || m.siteId === where.siteId)),
      ),
    },
    reservation: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `r${reservations.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        reservations.push(row);
        return row;
      }),
      findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
        reservations.filter((r) => r.orgId === where.orgId && r.productId === where.productId && r.status === where.status && (!where.siteId || r.siteId === where.siteId)),
      ),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = reservations.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      aggregate: jest.fn(async ({ where }: { where: Record<string, unknown> }) => ({
        _sum: { qty: D(reservations.filter((r) => r.orgId === where.orgId && r.productId === where.productId && r.status === where.status && (!where.siteId || r.siteId === where.siteId)).reduce((s, r) => s + Number((r.qty as Prisma.Decimal).toNumber()), 0)) },
      })),
    },
    product: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => products.find((p) => p.id === where.id) ?? null),
      findMany: jest.fn(async () => products),
    },
    workOrder: { findUnique: jest.fn(async () => null) },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  const events = { emit: jest.fn(async () => undefined) };
  return { prisma, events, movements, reservations };
}

describe('InventoryService', () => {
  it('receive posts an IN movement and computes balanceAfter from the ledger', async () => {
    const { prisma, events } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    const m = await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 100, warehouseId: 'wh1' } as never);
    expect(m.type).toBe('IN');
    expect(m.balanceAfter).toBe(100);
    expect(m.qty).toBe(100);
  });

  it('receive rejects non-positive qty', async () => {
    const { prisma, events } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await expect(
      svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 0 } as never),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('reserve refuses more than available (422)', async () => {
    const { prisma, events } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 10 } as never);
    await expect(
      svc.reserveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 11 } as never),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('reserve within available succeeds and is ACTIVE', async () => {
    const { prisma, events, reservations } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 10 } as never);
    const r = await svc.reserveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 4 } as never);
    expect(r.status).toBe('ACTIVE');
    expect(reservations.length).toBe(1);
  });

  it('issue consumes ACTIVE reservations oldest-first and marks consumed at zero', async () => {
    const { prisma, events, reservations } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 100 } as never);
    await svc.reserveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 30 } as never);
    await svc.reserveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 20 } as never);
    await svc.issueStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 40 } as never);
    expect(reservations[0].status).toBe('CONSUMED');
    expect((reservations[1].qty as Prisma.Decimal).toNumber()).toBe(10);
    expect(reservations[1].status).toBe('ACTIVE');
  });

  it('issue beyond available stock is refused (422) and writes no movement', async () => {
    const { prisma, events, movements } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 10 } as never);
    const before = movements.length;
    await expect(
      svc.issueStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 20 } as never),
    ).rejects.toMatchObject({ status: 422 });
    expect(movements.length).toBe(before);
  });

  it('adjust requires a reason and posts IN/OUT by delta sign', async () => {
    const { prisma, events } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await expect(
      svc.adjustStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', delta: 5, reason: '' } as never),
    ).rejects.toMatchObject({ status: 400 });
    await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 10 } as never);
    const m = await svc.adjustStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', delta: -3, reason: 'damage' } as never);
    expect(m.type).toBe('OUT');
    expect(m.qty).toBe(3);
    expect(m.balanceAfter).toBe(7);
  });

  it('transfer posts an OUT then an IN into the destination warehouse', async () => {
    const { prisma, events, movements } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 10, warehouseId: 'wh1' } as never);
    const { out, inn } = await svc.transferStock(store, { orgId: 'org_alpha', siteId: 'site_pune', warehouseId: 'wh1', toWarehouseId: 'wh2', productId: 'p1', qty: 4 } as never);
    expect(out.type).toBe('OUT');
    expect(out.warehouseId).toBe('wh1');
    expect(inn.type).toBe('IN');
    expect(inn.warehouseId).toBe('wh2');
    expect(movements.length).toBe(3);
  });

  it('receive and issue each emit a stock.movement event', async () => {
    const { prisma, events } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await svc.receiveStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 10 } as never);
    await svc.issueStock(store, { orgId: 'org_alpha', siteId: 'site_pune', productId: 'p1', qty: 3 } as never);
    expect(events.emit).toHaveBeenCalledTimes(2);
    expect(events.emit).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ type: 'stock.movement', payload: expect.objectContaining({ productId: 'p1', type: 'IN', qty: 10 }) }),
    );
    expect(events.emit).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ type: 'stock.movement', payload: expect.objectContaining({ type: 'OUT', qty: 3 }) }),
    );
  });

  it('org scope is enforced on writes', async () => {
    const { prisma, events } = makeFake();
    const svc = new InventoryService(prisma as never, events as never);
    await expect(
      svc.receiveStock(store, { orgId: 'other_org', siteId: 'site_pune', productId: 'p1', qty: 1 } as never),
    ).rejects.toMatchObject({ status: 403 });
  });
});
