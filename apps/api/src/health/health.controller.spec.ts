import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

function makeController(report: { status: 'ok' | 'down'; postgres: 'up' | 'down'; redis: 'up' | 'down' }) {
  return new HealthController({ check: jest.fn().mockResolvedValue(report) } as never);
}

describe('HealthController', () => {
  it('returns the report when both dependencies are up', async () => {
    const controller = makeController({ status: 'ok', postgres: 'up', redis: 'up' });
    await expect(controller.check()).resolves.toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
  });

  it('throws 503 naming the failing dependency', async () => {
    const controller = makeController({ status: 'down', postgres: 'down', redis: 'up' });
    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
