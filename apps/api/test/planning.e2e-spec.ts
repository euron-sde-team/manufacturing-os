import { ValidationPipe } from '@nestjs/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { seedDatabase } from '../prisma/seed';

// Planning/MRP e2e ported from apps/api/test/planning.test.js: MRP nets
// gross against on-hand minus reservations, plan transitions are strict
// (APPROVED terminal), and capacityCheck flags beyond-14-shift routings.
// Runs against the real test Postgres.
describe('planning e2e', () => {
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
      'MaterialRequirement', 'MrpRun', 'RoutingOperation', 'Routing',
      'BomItem', 'BomHeader', 'Product', 'Warehouse', 'Machine',
      'WorkCenter', 'ProductionLine', 'Department', 'Site',
      'Subscription', 'Organization', 'User',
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

  async function siteIdByCode(code: string) {
    const site = await prisma.site.findFirst({ where: { code } });
    if (!site) throw new Error(`site ${code} missing`);
    return site.id;
  }

  async function productByCode(code: string) {
    const p = await prisma.product.findFirst({ where: { code } });
    if (!p) throw new Error(`product ${code} missing`);
    return p;
  }

  it('MRP nets gross against on-hand (steel 1200 Pune + 300 Nashik): gross 2000 -> net 500', async () => {
    const planner = await token('planner@alpha.local', 'Planner@123');
    const pune = await siteIdByCode('PUNE');
    const fg = await productByCode('FG-1001');
    // Seeded BOM-FG1001 uses 2kg steel + 2% scrap; use 1000 units, so
    // gross is 2040, on-hand 1500 -> net 540 with scrap applied.
    const res = await request(app.getHttpServer())
      .post('/mrp')
      .set('Authorization', `Bearer ${planner}`)
      .send({ orgId: 'org_alpha', siteId: pune, productId: fg.id, quantity: 1000, dueDate: '2026-12-31' });
    expect(res.status).toBe(201);
    const steel = res.body.requirements.find((r: { componentCode: string }) => r.componentCode === 'RM-STEEL');
    expect(steel.grossQty).toBe(2040);
    expect(steel.onHand).toBe(1500);
    expect(steel.reserved).toBe(0);
    expect(steel.available).toBe(1500);
    expect(steel.netQty).toBe(540);
    expect(steel.shortage).toBe(true);
    // 125 setup + 1000 x 26 cycle = 26125 min -> ceil(/480) = 55 shifts,
    // beyond the 14-shift window (v1 capacityCheck), so capacity.ok is false.
    expect(res.body.capacity.ok).toBe(false);
    expect(res.body.capacity.shiftsRequired).toBe(55);
  });

  it('MRP refuses a product with no released BOM (422)', async () => {
    const planner = await token('planner@alpha.local', 'Planner@123');
    const pune = await siteIdByCode('PUNE');
    const fg = await productByCode('FG-1002');
    const res = await request(app.getHttpServer())
      .post('/mrp')
      .set('Authorization', `Bearer ${planner}`)
      .send({ orgId: 'org_alpha', siteId: pune, productId: fg.id, quantity: 10 });
    expect(res.status).toBe(422);
  });

  it('plan transitions: DRAFT -> APPROVED, APPROVED terminal; MRP_RUN -> CANCELLED', async () => {
    const planner = await token('planner@alpha.local', 'Planner@123');
    const pune = await siteIdByCode('PUNE');
    const fg = await productByCode('FG-1001');

    const plan = await request(app.getHttpServer())
      .post('/plans')
      .set('Authorization', `Bearer ${planner}`)
      .send({ orgId: 'org_alpha', siteId: pune, productId: fg.id, type: 'MAKE_TO_STOCK', quantity: 10, dueDate: '2026-12-31', runMrp: false });
    expect(plan.status).toBe(201);
    expect(plan.body.plan.status).toBe('DRAFT');

    const approved = await request(app.getHttpServer())
      .post(`/plans/${plan.body.plan.id}/transition`)
      .set('Authorization', `Bearer ${planner}`)
      .send({ to: 'APPROVED' });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('APPROVED');

    const terminal = await request(app.getHttpServer())
      .post(`/plans/${plan.body.plan.id}/transition`)
      .set('Authorization', `Bearer ${planner}`)
      .send({ to: 'CANCELLED' });
    expect(terminal.status).toBe(409);

    const plan2 = await request(app.getHttpServer())
      .post('/plans')
      .set('Authorization', `Bearer ${planner}`)
      .send({ orgId: 'org_alpha', siteId: pune, productId: fg.id, type: 'MAKE_TO_STOCK', quantity: 5, dueDate: '2026-12-31' });
    expect(plan2.status).toBe(201);
    expect(plan2.body.plan.status).toBe('MRP_RUN');

    const cancelled = await request(app.getHttpServer())
      .post(`/plans/${plan2.body.plan.id}/transition`)
      .set('Authorization', `Bearer ${planner}`)
      .send({ to: 'CANCELLED' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('CANCELLED');
  });

  it('capacity check flags 100,000 units of the seeded routing as beyond 14 shifts', async () => {
    const planner = await token('planner@alpha.local', 'Planner@123');
    const pune = await siteIdByCode('PUNE');
    const fg = await productByCode('FG-1001');
    const res = await request(app.getHttpServer())
      .post('/mrp')
      .set('Authorization', `Bearer ${planner}`)
      .send({ orgId: 'org_alpha', siteId: pune, productId: fg.id, quantity: 100000 });
    expect(res.status).toBe(201);
    expect(res.body.capacity.ok).toBe(false);
    expect(res.body.capacity.shiftsRequired).toBeGreaterThan(14);
  });

  it('site-scoped planner cannot run MRP for another site', async () => {
    const planner = await token('planner@alpha.local', 'Planner@123');
    const nashik = await siteIdByCode('NASHIK');
    const fg = await productByCode('FG-1001');
    const res = await request(app.getHttpServer())
      .post('/mrp')
      .set('Authorization', `Bearer ${planner}`)
      .send({ orgId: 'org_alpha', siteId: nashik, productId: fg.id, quantity: 10 });
    expect(res.status).toBe(403);
  });
});
