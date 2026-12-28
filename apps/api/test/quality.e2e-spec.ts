import { ValidationPipe } from '@nestjs/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { seedDatabase } from '../prisma/seed';

// Milestone 4 e2e: the seeded FG-1001 FINAL plan (length 99-101, weight
// 490-510) auto-creates an OPEN NCR on FAIL; the seeded OPEN NCR can be
// disposed as SCRAP. Runs against the real test Postgres.
describe('quality e2e', () => {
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
      'ProductionReport', 'DowntimeEvent', 'Reservation', 'CostSheet',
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
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password });
    expect(res.status).toBe(201);
    return res.body.token as string;
  }

  it('failed inspection auto-creates an OPEN NCR', async () => {
    const inspector = await token('quality@alpha.local', 'Quality@123');
    const plan = await prisma.inspectionPlan.findFirst();
    const before = await prisma.ncr.count();
    const res = await request(app.getHttpServer())
      .post('/inspections')
      .set('Authorization', `Bearer ${inspector}`)
      .send({
        planId: plan!.id,
        results: [
          { key: 'length', value: 100 },
          { key: 'weight', value: 485 },
          { key: 'hole_diameter', value: 10 },
        ],
        affectedQty: 3,
      });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('FAILED');
    expect(res.body.ncrId).toBeTruthy();
    expect(await prisma.ncr.count()).toBe(before + 1);
  });

  it('disposing the seeded OPEN NCR as SCRAP closes it', async () => {
    const admin = await token('admin@alpha.local', 'Alpha@123');
    const ncr = await prisma.ncr.findFirst({ where: { status: 'OPEN' } });
    const res = await request(app.getHttpServer())
      .post(`/ncrs/${ncr!.id}/dispose`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ disposition: 'SCRAP', approverNote: 'confirmed unusable' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CLOSED');
    expect(res.body.disposition).toBe('SCRAP');
  });
});
