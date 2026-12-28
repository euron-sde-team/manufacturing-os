import { HealthService } from './health.service';

function makeService(postgresOk: boolean, redisOk: boolean) {
  const prisma = {
    $queryRaw: jest.fn().mockImplementation(() => (postgresOk ? Promise.resolve([{ '?column?': 1 }]) : Promise.reject(new Error('connection refused')))),
  } as never;
  const redis = { ping: jest.fn().mockResolvedValue(redisOk) } as never;
  return new HealthService(prisma, redis);
}

describe('HealthService', () => {
  it('reports ok when Postgres and Redis answer', async () => {
    expect(await makeService(true, true).check()).toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
  });

  it('reports down naming Postgres when the query fails', async () => {
    expect(await makeService(false, true).check()).toEqual({ status: 'down', postgres: 'down', redis: 'up' });
  });

  it('reports down naming Redis when PING fails', async () => {
    expect(await makeService(true, false).check()).toEqual({ status: 'down', postgres: 'up', redis: 'down' });
  });
});
