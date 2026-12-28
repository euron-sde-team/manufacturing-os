import { ValidationPipe } from '@nestjs/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { seedDatabase } from '../prisma/seed';

// Master-data e2e ported from apps/api/test/masters.test.js: duplicate
// codes are refused per org/site and site-scoped users cannot create
// records at other sites. Runs against the real test Postgres.
describe('master data e2e', () => {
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

  async function siteIdByCode(code: string) {
    const site = await prisma.site.findFirst({ where: { code } });
    if (!site) throw new Error(`site ${code} missing`);
    return site.id;
  }

  it('creates warehouse, work centre and machine; duplicate codes refused', async () => {
    const admin = await token('admin@alpha.local', 'Alpha@123');
    const pune = await siteIdByCode('PUNE');
    const wh = await request(app.getHttpServer())
      .post('/warehouses')
      .set('Authorization', `Bearer ${admin}`)
      .send({ orgId: 'org_alpha', siteId: pune, code: 'WH-NEW', name: 'New Warehouse' });
    expect(wh.status).toBe(201);
    expect(wh.body.code).toBe('WH-NEW');

    const dupWh = await request(app.getHttpServer())
      .post('/warehouses')
      .set('Authorization', `Bearer ${admin}`)
      .send({ orgId: 'org_alpha', siteId: pune, code: 'WH-NEW', name: 'Dup' });
    expect(dupWh.status).toBe(409);

    const wc = await request(app.getHttpServer())
      .post('/work-centers')
      .set('Authorization', `Bearer ${admin}`)
      .send({ orgId: 'org_alpha', siteId: pune, code: 'WC-NEW', name: 'New Centre' });
    expect(wc.status).toBe(201);

    const m = await request(app.getHttpServer())
      .post('/machines')
      .set('Authorization', `Bearer ${admin}`)
      .send({ orgId: 'org_alpha', siteId: pune, code: 'M-NEW', name: 'New Machine', workCenterId: wc.body.id });
    expect(m.status).toBe(201);
    expect(m.body.status).toBe('IDLE');

    const dupM = await request(app.getHttpServer())
      .post('/machines')
      .set('Authorization', `Bearer ${admin}`)
      .send({ orgId: 'org_alpha', siteId: pune, code: 'M-NEW', name: 'Dup' });
    expect(dupM.status).toBe(409);
  });

  it('site-scoped user cannot create a warehouse at another site', async () => {
    const nashik = await token('nashik@alpha.local', 'Nashik@123');
    const pune = await siteIdByCode('PUNE');
    const res = await request(app.getHttpServer())
      .post('/warehouses')
      .set('Authorization', `Bearer ${nashik}`)
      .send({ orgId: 'org_alpha', siteId: pune, code: 'WH-NOPE', name: 'Nope' });
    expect(res.status).toBe(403);
  });

  it('lists only the caller sites machines for a site manager', async () => {
    const nashik = await token('nashik@alpha.local', 'Nashik@123');
    const res = await request(app.getHttpServer())
      .get('/machines')
      .set('Authorization', `Bearer ${nashik}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    const nashikId = await siteIdByCode('NASHIK');
    expect(res.body.every((m: { siteId: string }) => m.siteId === nashikId)).toBe(true);
  });

  it('machine status changes audit and invalid status is refused', async () => {
    const admin = await token('admin@alpha.local', 'Alpha@123');
    const pune = await siteIdByCode('PUNE');
    const m = await request(app.getHttpServer())
      .post('/machines')
      .set('Authorization', `Bearer ${admin}`)
      .send({ orgId: 'org_alpha', siteId: pune, code: 'M-STATUS', name: 'Status Machine' });
    expect(m.status).toBe(201);

    const ok = await request(app.getHttpServer())
      .patch(`/machines/${m.body.id}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'MAINTENANCE', reason: 'Scheduled service' });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('MAINTENANCE');

    const bad = await request(app.getHttpServer())
      .patch(`/machines/${m.body.id}/status`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'BROKEN' });
    expect(bad.status).toBe(400);

    const audits = await prisma.auditLog.findMany({
      where: { entityType: 'machine', entityId: m.body.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].toStatus).toBe('MAINTENANCE');
  });
});
