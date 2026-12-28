import { ValidationPipe } from '@nestjs/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { seedDatabase } from '../prisma/seed';

// Milestone 4 e2e: stock is ledger-only — receive posts an IN movement,
// issuing beyond available stock is refused, and the position is recomputed
// from the ledger. Runs against the real test Postgres.
describe('inventory e2e', () => {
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

  it('seeded RM-STEEL on-hand is 1200 and over-issue is refused', async () => {
    const store = await token('store@alpha.local', 'Store@123');
    const steel = await prisma.product.findFirst({ where: { code: 'RM-STEEL' } });
    const org = await prisma.organization.findFirst();
    const pune = await prisma.site.findFirst({ where: { code: 'PUNE' } });
    const position = await request(app.getHttpServer())
      .get(`/inventory?productId=${steel!.id}&orgId=${org!.id}&siteId=${pune!.id}`)
      .set('Authorization', `Bearer ${store}`);
    expect(position.status).toBe(200);
    expect(position.body[0].onHand).toBe(1200);
    await request(app.getHttpServer())
      .post('/inventory/issue')
      .set('Authorization', `Bearer ${store}`)
      .send({ orgId: org!.id, siteId: pune!.id, productId: steel!.id, qty: 99999 })
      .expect(422);
    const ok = await request(app.getHttpServer())
      .post('/inventory/issue')
      .set('Authorization', `Bearer ${store}`)
      .send({ orgId: org!.id, siteId: pune!.id, productId: steel!.id, qty: 100 });
    expect(ok.status).toBe(201);
    expect(ok.body.type).toBe('OUT');
    const after = await request(app.getHttpServer())
      .get(`/inventory?productId=${steel!.id}&orgId=${org!.id}&siteId=${pune!.id}`)
      .set('Authorization', `Bearer ${store}`);
    expect(after.body[0].onHand).toBe(1100);
  });
});
