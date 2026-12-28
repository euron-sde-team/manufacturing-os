import { ValidationPipe } from '@nestjs/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { seedDatabase } from '../prisma/seed';

// BOM e2e ported from apps/api/test/bom.test.js: explosion math with
// scrap, released BOMs are immutable, DRAFT BOMs release once and only
// when they have components. Runs against the real test Postgres.
describe('bom e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    prisma = moduleRef.get<PrismaService>(PrismaService);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = [
      'DomainEvent', 'AuditLog', 'Ncr', 'Inspection', 'InspectionPlan',
      'WorkOrderOperation', 'WorkOrder', 'ProductionPlan', 'StockMovement',
      'RoutingOperation', 'Routing', 'BomItem', 'BomHeader', 'Product',
      'Warehouse', 'Machine', 'WorkCenter', 'ProductionLine', 'Department',
      'Site', 'Subscription', 'Organization', 'User',
    ];
    for (const table of tables) {
      await prisma.$executeRawUnsafe(`DELETE FROM "${table}"`);
    }
    await seedDatabase(prisma);
  });

  async function token(email: string, password: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password });
    expect(res.status).toBe(201);
    return res.body.token as string;
  }

  async function productByCode(code: string) {
    const p = await prisma.product.findFirst({ where: { code } });
    if (!p) throw new Error(`product ${code} missing`);
    return p;
  }

  async function bomByCode(code: string) {
    const b = await prisma.bomHeader.findFirst({ where: { code } });
    if (!b) throw new Error(`bom ${code} missing`);
    return b;
  }

  it('explodes FG-1001 x1000: steel 2040 (2kg + 2% scrap), fasteners 8000', async () => {
    const admin = await token('admin@alpha.local', 'Alpha@123');
    const bom = await bomByCode('BOM-FG1001');
    const res = await request(app.getHttpServer())
      .get(`/boms/${bom.id}/explode?quantity=1000`)
      .set('Authorization', `Bearer ${admin}`);
    expect(res.status).toBe(200);
    const steel = res.body.find((l: { componentCode: string }) => l.componentCode === 'RM-STEEL');
    expect(steel.requiredQty).toBe(2040);
    expect(res.body.find((l: { componentCode: string }) => l.componentCode === 'RM-FAST').requiredQty).toBe(8000);
  });

  it('DRAFT BOM releases once; releasing a released BOM is refused', async () => {
    const admin = await token('admin@alpha.local', 'Alpha@123');
    const draft = await bomByCode('BOM-FG1002');
    const ok = await request(app.getHttpServer())
      .post(`/boms/${draft.id}/release`)
      .set('Authorization', `Bearer ${admin}`);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('RELEASED');

    const again = await request(app.getHttpServer())
      .post(`/boms/${draft.id}/release`)
      .set('Authorization', `Bearer ${admin}`);
    expect(again.status).toBe(409);

    const released = await bomByCode('BOM-FG1001');
    const releasedAgain = await request(app.getHttpServer())
      .post(`/boms/${released.id}/release`)
      .set('Authorization', `Bearer ${admin}`);
    expect(releasedAgain.status).toBe(409);
  });

  it('released BOM items are immutable', async () => {
    const admin = await token('admin@alpha.local', 'Alpha@123');
    const released = await bomByCode('BOM-FG1001');
    const item = await prisma.bomItem.findFirst({ where: { bomHeaderId: released.id } });
    expect(item).toBeTruthy();
    const res = await request(app.getHttpServer())
      .patch(`/boms/${released.id}/items/${item!.id}`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ qtyPerParent: 99 });
    expect(res.status).toBe(409);
  });

  it('create BOM with items then release; empty BOM cannot release', async () => {
    const admin = await token('admin@alpha.local', 'Alpha@123');
    const pune = await prisma.site.findFirst({ where: { code: 'PUNE' } });
    const fg = await productByCode('FG-1002');
    const steel = await productByCode('RM-STEEL');

    const created = await request(app.getHttpServer())
      .post('/boms')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        orgId: 'org_alpha',
        siteId: pune!.id,
        parentProductId: fg.id,
        code: 'BOM-NEW',
        revision: '2.0',
        items: [{ componentId: steel.id, qtyPerParent: 2, scrapPct: 1 }],
      });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('DRAFT');
    expect(created.body.items).toHaveLength(1);

    const released = await request(app.getHttpServer())
      .post(`/boms/${created.body.id}/release`)
      .set('Authorization', `Bearer ${admin}`);
    expect(released.status).toBe(200);

    const empty = await request(app.getHttpServer())
      .post('/boms')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        orgId: 'org_alpha',
        siteId: pune!.id,
        parentProductId: fg.id,
        code: 'BOM-EMPTY',
        revision: '3.0',
      });
    expect(empty.status).toBe(201);
    const emptyRelease = await request(app.getHttpServer())
      .post(`/boms/${empty.body.id}/release`)
      .set('Authorization', `Bearer ${admin}`);
    expect(emptyRelease.status).toBe(422);
  });
});
