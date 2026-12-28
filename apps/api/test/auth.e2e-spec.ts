import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { seedDatabase } from '../prisma/seed';

// HTTP tests ported from apps/api/test/http.test.js and auth.test.js.
// They run against the real (test) Postgres with the first migration
// applied, and reseed before each test so rate-limit state never leaks.
describe('auth e2e', () => {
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
    // Delete in an order that respects the plain-string foreign keys the
    // v1 schema uses (no FK constraints, but keep it tidy anyway).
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

  it('POST /auth/login returns a token for a valid user', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@alpha.local', password: 'Alpha@123' });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toEqual(expect.objectContaining({ role: 'ORG_ADMIN', orgId: 'org_alpha' }));
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('POST /auth/login rejects a wrong password with 401', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@alpha.local', password: 'Wrong@123' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('POST /auth/login rejects an unknown email with the same 401', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nobody@alpha.local', password: 'Alpha@123' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('POST /auth/login rejects an empty password with 400 before the database', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@alpha.local', password: '' });
    expect(res.status).toBe(400);
  });

  it('GET /auth/me returns the signed-in user with a valid token', async () => {
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'operator@alpha.local', password: 'Operator@123' });
    expect(login.status).toBe(201);
    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({ email: 'operator@alpha.local', role: 'OPERATOR' }));
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('GET /auth/me returns 401 without a token', async () => {
    const res = await request(app.getHttpServer()).get('/auth/me');
    expect(res.status).toBe(401);
  });

  it('GET /auth/me returns 401 with a forged token', async () => {
    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer forged.token.value');
    expect(res.status).toBe(401);
  });

  it('rate-limits repeated failed logins with 429', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@alpha.local', password: 'Wrong@123' });
      expect(res.status).toBe(401);
    }
    const blocked = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@alpha.local', password: 'Wrong@123' });
    expect(blocked.status).toBe(429);
  });
});
