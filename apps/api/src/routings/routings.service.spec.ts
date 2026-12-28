import { RoutingsService } from './routings.service';
import { ROLES } from '@mos/shared';

const admin = { id: 'u1', email: 'admin@alpha.local', name: 'Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: true };

function makePrisma(routing: Record<string, unknown>) {
  return {
    routing: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === routing.id ? routing : null)),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data, id: 'r-new' })),
    },
    routingOperation: {
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      findMany: jest.fn(async () => []),
    },
    product: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id, orgId: 'org_alpha', siteId: 'site_pune' })) },
    auditLog: { create: jest.fn(async () => ({})) },
  } as never;
}

const draftRouting = { id: 'r1', orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', code: 'R-1', revision: '1.0', status: 'DRAFT' };

describe('RoutingsService', () => {
  it('cannot release a routing with no operations (422)', async () => {
    const svc = new RoutingsService(makePrisma(draftRouting));
    await expect(svc.release(admin, 'r1')).rejects.toMatchObject({ status: 422 });
  });

  it('cannot re-release a released routing (409)', async () => {
    const svc = new RoutingsService(makePrisma({ ...draftRouting, status: 'RELEASED' }));
    await expect(svc.release(admin, 'r1')).rejects.toMatchObject({ status: 409 });
  });

  it('refuses duplicate operation sequence numbers on create', async () => {
    const svc = new RoutingsService(makePrisma(draftRouting));
    await expect(
      svc.create(admin, {
        orgId: 'org_alpha', siteId: 'site_pune', productId: 'fg1', code: 'R-2', revision: '1.0',
        operations: [
          { seq: 10, name: 'Cut', cycleMinutes: 5 },
          { seq: 10, name: 'Weld', cycleMinutes: 5 },
        ],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
