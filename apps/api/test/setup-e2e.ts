// Runs before any test module is loaded: point Prisma at the dedicated
// test database (migrated with `prisma migrate deploy`) and give the JWT
// module a fixed test secret.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://mes:mes_dev_password@localhost:5433/manufacturing_os_test?schema=public';
process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6380';
process.env.JWT_SECRET = 'e2e-test-secret-that-is-long-enough';
process.env.SEED_ON_START = 'false';
