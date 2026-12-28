import { Prisma } from '@prisma/client';
import { BomService } from './bom.service';
import { ROLES } from '@mos/shared';

const admin = { id: 'u1', email: 'admin@alpha.local', name: 'Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: true };

function makePrisma() {
  const header = { id: 'bom1', orgId: 'org_alpha', siteId: 'site_pune', parentProductId: 'fg1', code: 'BOM-1', revision: '1.0', status: 'RELEASED', createdAt: new Date(), updatedAt: new Date() };
  const items = [
    { id: 'i1', bomHeaderId: 'bom1', componentId: 'rm-steel', componentCode: 'RM-STEEL', qtyPerParent: new Prisma.Decimal(2), scrapPct: new Prisma.Decimal(2) },
    { id: 'i2', bomHeaderId: 'bom1', componentId: 'rm-fast', componentCode: 'RM-FAST', qtyPerParent: new Prisma.Decimal(8), scrapPct: new Prisma.Decimal(0) },
  ];
  return {
    bomHeader: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === 'bom1' ? header : null)),
      findMany: jest.fn(async () => [header]),
    },
    bomItem: { findMany: jest.fn(async () => items), count: jest.fn(async () => items.length) },
  } as never;
}

describe('BomService.explode', () => {
  it('applies qty x quantity x (1 + scrap%) per component', async () => {
    const svc = new BomService(makePrisma());
    const lines = await svc.explode(admin, 'bom1', 1000);
    const steel = lines.find((l) => l.componentCode === 'RM-STEEL');
    expect(steel?.requiredQty).toBe(2040);
    expect(lines.find((l) => l.componentCode === 'RM-FAST')?.requiredQty).toBe(8000);
  });

  it('rejects a non-positive quantity', async () => {
    const svc = new BomService(makePrisma());
    await expect(svc.explode(admin, 'bom1', 0)).rejects.toMatchObject({ status: 400 });
  });

  it('returns 404 for an unknown BOM', async () => {
    const svc = new BomService(makePrisma());
    await expect(svc.explode(admin, 'nope', 10)).rejects.toMatchObject({ status: 404 });
  });
});
