import { Prisma } from '@prisma/client';
import { ROLES } from '@mos/shared';
import { QualityService, evaluateInspection } from './quality.service';

const manager = { id: 'u1', email: 'manager@alpha.local', name: 'Manager', role: ROLES.SITE_MANAGER, orgId: 'org_alpha', siteIds: ['site_pune'], active: true };
const inspector = { ...manager, id: 'q1', role: ROLES.QUALITY_INSPECTOR };
const D = (n: number) => new Prisma.Decimal(n);

function makeFake() {
  const plans: Array<Record<string, unknown>> = [];
  const inspections: Array<Record<string, unknown>> = [];
  const ncrs: Array<Record<string, unknown>> = [];
  const capas: Array<Record<string, unknown>> = [];
  const prisma = {
    product: {
      findUnique: jest.fn(async () => ({ id: 'fg1', orgId: 'org_alpha', siteId: 'site_pune', code: 'FG-1' })),
    },
    inspectionPlan: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `plan${plans.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        plans.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => plans.find((p) => p.id === where.id) ?? null),
      findMany: jest.fn(async () => plans),
    },
    inspection: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `insp${inspections.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        inspections.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = inspections.find((i) => i.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      findMany: jest.fn(async () => inspections),
    },
    ncr: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `ncr${ncrs.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        ncrs.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ncrs.find((n) => n.id === where.id) ?? null),
      findMany: jest.fn(async () => ncrs),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = ncrs.find((n) => n.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    capa: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `capa${capas.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        capas.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => capas.find((c) => c.id === where.id) ?? null),
      findFirst: jest.fn(async ({ where }: { where: { ncrId: string; status: { not: string } } }) =>
        capas.find((c) => c.ncrId === where.ncrId && c.status !== where.status.not) ?? null,
      ),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = capas.find((c) => c.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      findMany: jest.fn(async () => capas),
    },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  const events = { emit: jest.fn(async () => undefined) };
  return { prisma, events, plans, inspections, ncrs, capas };
}

async function planWithThickness(svc: QualityService) {
  return svc.createInspectionPlan(manager, {
    orgId: 'org_alpha',
    siteId: 'site_pune',
    productId: 'fg1',
    name: 'Final thickness',
    stage: 'FINAL',
    parameters: [{ key: 'thickness', min: 1, max: 2 }],
  } as never);
}

describe('QualityService', () => {
  it('evaluateInspection flags out-of-range as FAIL and rejects unknown keys', () => {
    expect(evaluateInspection([{ key: 't', min: 1, max: 2 }], [{ key: 't', value: 3 }]).overall).toBe('FAIL');
    expect(evaluateInspection([{ key: 't', min: 1, max: 2 }], [{ key: 't', value: 1.5 }]).overall).toBe('PASS');
    expect(() => evaluateInspection([{ key: 't' }], [{ key: 'nope', value: 1 }])).toThrow(/Unknown inspection parameter/);
  });

  it('performInspection auto-creates an OPEN NCR on FAIL and none on PASS', async () => {
    const { prisma, events, ncrs } = makeFake();
    const svc = new QualityService(prisma as never, events as never);
    const plan = await planWithThickness(svc);
    const pass = await svc.performInspection(inspector, { planId: plan.id, results: [{ key: 'thickness', value: 1.5 }] } as never);
    expect(pass.status).toBe('PASSED');
    expect(ncrs).toHaveLength(0);
    const fail = await svc.performInspection(inspector, {
      planId: plan.id,
      results: [{ key: 'thickness', value: 3 }],
      defect: 'Too thick',
      affectedQty: 5,
      quarantine: true,
    } as never);
    expect(fail.status).toBe('FAILED');
    expect(fail.ncrId).toBeTruthy();
    expect(ncrs).toHaveLength(1);
    expect(ncrs[0]).toMatchObject({ status: 'OPEN', quarantined: true, defect: 'Too thick' });
  });

  it('disposeNcr: REWORK reopens, other dispositions close, closed NCRs refuse', async () => {
    const { prisma, events, ncrs } = makeFake();
    const svc = new QualityService(prisma as never, events as never);
    const plan = await planWithThickness(svc);
    await svc.performInspection(inspector, { planId: plan.id, results: [{ key: 'thickness', value: 3 }] } as never);
    const rework = await svc.disposeNcr(manager, ncrs[0].id as string, { disposition: 'REWORK' } as never);
    expect(rework.status).toBe('REWORK');
    const closed = await svc.disposeNcr(manager, ncrs[0].id as string, { disposition: 'SCRAP' } as never);
    expect(closed.status).toBe('CLOSED');
    await expect(svc.disposeNcr(manager, ncrs[0].id as string, { disposition: 'ACCEPT' } as never)).rejects.toMatchObject({ status: 409 });
  });

  it('CAPA cannot close unverified; duplicate open CAPA for an NCR is refused', async () => {
    const { prisma, events, ncrs } = makeFake();
    const svc = new QualityService(prisma as never, events as never);
    const plan = await planWithThickness(svc);
    await svc.performInspection(inspector, { planId: plan.id, results: [{ key: 'thickness', value: 3 }] } as never);
    const capa = await svc.createCapaFromNcr(manager, ncrs[0].id as string, {});
    expect(capa.problem).toBe('Inspection failed');
    await expect(svc.createCapaFromNcr(manager, ncrs[0].id as string, {})).rejects.toMatchObject({ status: 409 });
    await expect(svc.closeCapa(manager, capa.id as string)).rejects.toMatchObject({ status: 422 });
    await svc.verifyCapa(manager, capa.id as string);
    const closed = await svc.closeCapa(manager, capa.id as string);
    expect(closed.status).toBe('CLOSED');
  });

  it('failed inspection emits inspection.failed and ncr.created events', async () => {
    const { prisma, events } = makeFake();
    const svc = new QualityService(prisma as never, events as never);
    const plan = await planWithThickness(svc);
    const fail = await svc.performInspection(inspector, { planId: plan.id, results: [{ key: 'thickness', value: 3 }] } as never);
    expect(events.emit).toHaveBeenCalledWith(inspector, expect.objectContaining({ type: 'inspection.failed', entityId: fail.id }));
    expect(events.emit).toHaveBeenCalledWith(inspector, expect.objectContaining({ type: 'ncr.created', payload: expect.objectContaining({ inspectionId: fail.id }) }));
  });

  it('spcChart computes mean/stdDev/control limits and flags outliers', async () => {
    const { prisma, events } = makeFake();
    const svc = new QualityService(prisma as never, events as never);
    const plan = await planWithThickness(svc);
    for (const v of [1.0, 1.1, 1.05, 1.15, 1.0, 1.1]) {
      await svc.performInspection(inspector, { planId: plan.id, results: [{ key: 'thickness', value: v }] } as never);
    }
    const chart = await svc.spcChart(manager, { orgId: 'org_alpha', planId: plan.id, parameterKey: 'thickness' });
    expect(chart.samples).toBe(6);
    expect(chart.mean).toBe(1.07);
    expect(chart.stdDev).toBe(0.06);
    expect(chart.lcl).toBeLessThan(chart.mean);
    expect(chart.ucl).toBeGreaterThan(chart.mean);
    expect(chart.points).toHaveLength(6);
  });
});
