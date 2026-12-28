import { ValidationPipe } from '@nestjs/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { seedDatabase } from '../prisma/seed';

// Milestone 4 e2e: seeded WO-5001 is RELEASED (qty 100). Production reporting
// caps at the authorized quantity; invalid transitions are refused. Runs
// against the real test Postgres.
describe('work orders e2e', () => {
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

  it('WO-5001 is RELEASED and reports cannot exceed remaining authorized quantity', async () => {
    const operator = await token('operator@alpha.local', 'Operator@123');
    const wo = await prisma.workOrder.findFirst({ where: { number: 'WO-5001' } });
    const ops = await prisma.workOrderOperation.findMany({ where: { workOrderId: wo!.id }, orderBy: { seq: 'asc' } });
    expect(ops[0].status).toBe('PENDING');
    await request(app.getHttpServer())
      .post(`/work-orders/${wo!.id}/operations/${ops[0].seq}/start`)
      .set('Authorization', `Bearer ${operator}`)
      .expect(200);
    // 101 > 100 authorized -> refused
    await request(app.getHttpServer())
      .post(`/work-orders/${wo!.id}/report`)
      .set('Authorization', `Bearer ${operator}`)
      .send({ seq: ops[0].seq, goodQty: 101 })
      .expect(422);
    const ok = await request(app.getHttpServer())
      .post(`/work-orders/${wo!.id}/report`)
      .set('Authorization', `Bearer ${operator}`)
      .send({ seq: ops[0].seq, goodQty: 40, laborHours: 2, machineHours: 1 });
    expect(ok.status).toBe(201);
    expect(ok.body.workOrder.goodQty).toBe(40);
    expect(ok.body.workOrder.completedQty).toBe(40);
  });

  it('invalid transition (RELEASED -> DRAFT) is refused with 409', async () => {
    const manager = await token('manager@alpha.local', 'Manager@123');
    const wo = await prisma.workOrder.findFirst({ where: { number: 'WO-5001' } });
    const res = await request(app.getHttpServer())
      .post(`/work-orders/${wo!.id}/transition`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ to: 'DRAFT' });
    expect(res.status).toBe(409);
  });

  it('kanban groups work orders by status', async () => {
    const manager = await token('manager@alpha.local', 'Manager@123');
    const res = await request(app.getHttpServer())
      .get('/work-orders-kanban')
      .set('Authorization', `Bearer ${manager}`);
    expect(res.status).toBe(200);
    expect(res.body.RELEASED).toHaveLength(1);
    expect(res.body.RELEASED[0].number).toBe('WO-5001');
  });
});
