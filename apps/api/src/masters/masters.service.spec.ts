import { Prisma } from '@prisma/client';
import { MastersService } from './masters.service';
import { ROLES } from '@mos/shared';

const admin = { id: 'u1', email: 'admin@alpha.local', name: 'Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: true };
const nashikUser = { id: 'u2', email: 'nashik@alpha.local', name: 'Nashik', role: ROLES.SITE_MANAGER, orgId: 'org_alpha', siteIds: ['site_nashik'], active: true };

function makeFake() {
  const machines: Array<Record<string, unknown>> = [
    { id: 'm1', orgId: 'org_alpha', siteId: 'site_pune', code: 'M-1', name: 'Press', workCenterId: null, status: 'IDLE', statusReason: '', hourlyRate: new Prisma.Decimal(300), createdAt: new Date(), updatedAt: new Date() },
  ];
  return {
    machine: {
      findUnique: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id) return machines.find((m) => m.id === where.id) ?? null;
        if (where.orgId_siteId_code) {
          const k = where.orgId_siteId_code as { orgId: string; siteId: string; code: string };
          return machines.find((m) => m.orgId === k.orgId && m.siteId === k.siteId && m.code === k.code) ?? null;
        }
        return null;
      }),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const m = machines[0];
        Object.assign(m, data);
        return m;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `m${machines.length + 1}`, ...data };
        machines.push(row);
        return row;
      }),
      findMany: jest.fn(async () => machines),
    },
    warehouse: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null), create: jest.fn() },
    workCenter: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null), create: jest.fn() },
    auditLog: { create: jest.fn(async () => ({})) },
  };
}

const makePrisma = () => makeFake() as never;

describe('MastersService', () => {
  it('creates a machine with IDLE default status', async () => {
    const svc = new MastersService(makePrisma());
    const created = await svc.createMachine(admin, { orgId: 'org_alpha', siteId: 'site_pune', code: 'M-NEW', name: 'New' });
    expect(created.status).toBe('IDLE');
    expect(created.hourlyRate).toBe(300);
  });

  it('refuses a duplicate machine code at the same site', async () => {
    const svc = new MastersService(makePrisma());
    await expect(svc.createMachine(admin, { orgId: 'org_alpha', siteId: 'site_pune', code: 'M-1', name: 'Dup' }))
      .rejects.toMatchObject({ status: 409 });
  });

  it('site-scoped user cannot create a machine at another site', async () => {
    const svc = new MastersService(makePrisma());
    await expect(svc.createMachine(nashikUser, { orgId: 'org_alpha', siteId: 'site_pune', code: 'M-X', name: 'X' }))
      .rejects.toMatchObject({ status: 403 });
  });

  it('setMachineStatus validates status, applies and audits', async () => {
    const prisma = makeFake();
    const svc = new MastersService(prisma as never);
    await expect(svc.setMachineStatus(admin, 'm1', { status: 'BROKEN' as never })).rejects.toMatchObject({ status: 400 });
    const updated = await svc.setMachineStatus(admin, 'm1', { status: 'MAINTENANCE', reason: 'Service' });
    expect(updated.status).toBe('MAINTENANCE');
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });
});
