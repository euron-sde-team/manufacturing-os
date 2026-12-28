import { Prisma } from '@prisma/client';
import { PlanningService } from './planning.service';
import { ROLES } from '@mos/shared';

const planner = { id: 'u1', email: 'planner@alpha.local', name: 'Planner', role: ROLES.PRODUCTION_PLANNER, orgId: 'org_alpha', siteIds: ['site_pune'], active: true };

function makeFake(status: string) {
  const plan = { id: 'plan1', orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', quantity: new Prisma.Decimal(10), dueDate: null, priority: 'MEDIUM', type: 'MAKE_TO_STOCK', status, mrpRunId: null, source: null, sourceId: null, createdAt: new Date(), updatedAt: new Date() };
  return {
    productionPlan: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === 'plan1' ? plan : null)),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...plan, ...data })),
    },
    routingOperation: { findMany: jest.fn(async () => []) },
    auditLog: { create: jest.fn(async () => ({})) },
  };
}

const makePrisma = (status: string) => makeFake(status) as never;

describe('PlanningService', () => {
  it('DRAFT -> APPROVED is allowed and audited', async () => {
    const prisma = makeFake('DRAFT');
    const svc = new PlanningService(prisma as never);
    const updated = await svc.transitionPlan(planner, 'plan1', 'APPROVED');
    expect(updated.status).toBe('APPROVED');
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it('APPROVED is terminal (409 on any further transition)', async () => {
    const svc = new PlanningService(makePrisma('APPROVED'));
    await expect(svc.transitionPlan(planner, 'plan1', 'CANCELLED')).rejects.toMatchObject({ status: 409 });
  });

  it('unknown status is refused with 400', async () => {
    const svc = new PlanningService(makePrisma('DRAFT'));
    await expect(svc.transitionPlan(planner, 'plan1', 'BOGUS')).rejects.toMatchObject({ status: 400 });
  });

  it('capacityCheck with no operations needs no shifts', async () => {
    const svc = new PlanningService(makePrisma('DRAFT'));
    const res = await svc.capacityCheck('r1', 100);
    expect(res.ok).toBe(true);
    expect(res.shiftsRequired).toBe(0);
  });
});
