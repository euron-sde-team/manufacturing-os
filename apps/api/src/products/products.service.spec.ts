import { Prisma } from '@prisma/client';
import { ProductsService } from './products.service';
import { ROLES } from '@mos/shared';

const admin = { id: 'u1', email: 'admin@alpha.local', name: 'Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: true };
const betaUser = { id: 'u2', email: 'x@beta.local', name: 'Beta', role: ROLES.ORG_ADMIN, orgId: 'org_beta', siteIds: [], active: true };

function makePrisma(products: Array<Record<string, unknown>> = []) {
  const store = [...products];
  return {
    product: {
      findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
        store.filter((p) => !where.orgId || p.orgId === where.orgId),
      ),
      findUnique: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id) return store.find((p) => p.id === where.id) ?? null;
        if (where.orgId_code) {
          const key = where.orgId_code as { orgId: string; code: string };
          return store.find((p) => p.orgId === key.orgId && p.code === key.code) ?? null;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `p${store.length + 1}`, ...data };
        store.push(row);
        return row;
      }),
    },
    _store: store,
  } as never;
}

const raw = (code: string, orgId = 'org_alpha') => ({
  id: `id-${code}`, orgId, siteId: null, code, name: `Product ${code}`, type: 'FINISHED',
  uom: 'pcs', category: 'General', status: 'ACTIVE',
  unitCost: new Prisma.Decimal(10), minStock: new Prisma.Decimal(0),
  maxStock: new Prisma.Decimal(100), reorderPoint: new Prisma.Decimal(5),
  description: '', createdAt: new Date(), updatedAt: new Date(),
});

describe('ProductsService', () => {
  it('creates a product and returns Decimal fields as numbers', async () => {
    const svc = new ProductsService(makePrisma());
    const created = await svc.create(admin, { orgId: 'org_alpha', code: 'FG-1', name: 'Gadget', type: 'FINISHED', uom: 'pcs' });
    expect(created.unitCost).toBe(0);
    expect(typeof created.unitCost).toBe('number');
    expect(created.type).toBe('FINISHED');
  });

  it('rejects a duplicate code in the same org with 409', async () => {
    const svc = new ProductsService(makePrisma([raw('FG-1')]));
    await expect(svc.create(admin, { orgId: 'org_alpha', code: 'FG-1', name: 'Dup', type: 'FINISHED', uom: 'pcs' }))
      .rejects.toMatchObject({ status: 409 });
  });

  it('allows the same code in a different org', async () => {
    const svc = new ProductsService(makePrisma([raw('FG-1')]));
    const created = await svc.create(betaUser, { orgId: 'org_beta', code: 'FG-1', name: 'Beta', type: 'FINISHED', uom: 'pcs' });
    expect(created.orgId).toBe('org_beta');
  });

  it('rejects cross-org writes', async () => {
    const svc = new ProductsService(makePrisma());
    await expect(svc.create(betaUser, { orgId: 'org_alpha', code: 'FG-9', name: 'X', type: 'FINISHED', uom: 'pcs' }))
      .rejects.toMatchObject({ status: 403 });
  });

  it('returns 404 for a product of another org', async () => {
    const svc = new ProductsService(makePrisma([raw('FG-1')]));
    await expect(svc.getById(betaUser, 'id-FG-1')).rejects.toMatchObject({ status: 404 });
  });
});
