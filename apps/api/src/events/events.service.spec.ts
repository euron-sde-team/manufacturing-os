import { ConfigService } from '@nestjs/config';
import { EventsService } from './events.service';
import type { AuthUser } from '../auth/auth.types';

const config = new ConfigService({ REDIS_URL: 'redis://localhost:6380' }) as never;

const user = { id: 'u1', orgId: 'org1', siteIds: ['s1'] } as AuthUser;

function harness(queue: { add: jest.Mock }) {
  const created: unknown[] = [];
  const prisma = {
    domainEvent: {
      create: jest.fn(async ({ data }: { data: unknown }) => {
        created.push(data);
        return { id: 'e1', ...data as object };
      }),
    },
  } as never;
  const service = new EventsService(prisma, config, queue as never);
  return { service, queue, created };
}

describe('EventsService', () => {
  it('persists the event row and enqueues it with the same payload', async () => {
    const queue = { add: jest.fn().mockResolvedValue({ id: 'j1' }) };
    const { service, created } = harness(queue);
    await service.emit(user, { type: 'work_order.transitioned', entityType: 'workOrder', entityId: 'wo1', payload: { to: 'RELEASED' } });
    expect(created).toHaveLength(1);
    expect(queue.add).toHaveBeenCalledWith('work_order.transitioned', expect.objectContaining({ entityId: 'wo1', payload: { to: 'RELEASED' } }));
  });

  it('falls back to the user org when the event has none', async () => {
    const queue = { add: jest.fn().mockResolvedValue({ id: 'j1' }) };
    const { service, created } = harness(queue);
    await service.emit(user, { type: 'inspection.failed', entityType: 'inspection', entityId: 'i1' });
    expect(created[0]).toMatchObject({ orgId: 'org1', actorId: 'u1' });
  });

  it('does not fail the request when enqueue fails', async () => {
    const queue = { add: jest.fn().mockRejectedValue(new Error('redis down')) };
    const { service, created } = harness(queue);
    await expect(
      service.emit(user, { type: 'downtime.recorded', entityType: 'downtime', entityId: 'd1' }),
    ).resolves.toBeUndefined();
    expect(created).toHaveLength(1);
  });
});
