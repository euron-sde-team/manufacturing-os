import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';

export interface DomainEventInput {
  type: string;
  orgId?: string | null;
  siteId?: string | null;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
}

export const EVENT_QUEUE = 'domain-events';

/**
 * Emits domain events: persists a DomainEvent row (audit trail / replay) and
 * enqueues the same event on the BullMQ `domain-events` queue for the worker.
 * Queue failures never fail the originating request — the persisted row is
 * the source of truth and the worker can replay from it.
 */
@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @InjectQueue(EVENT_QUEUE) private readonly queue: Queue,
  ) {}

  async emit(user: AuthUser | null, event: DomainEventInput): Promise<void> {
    const row = await this.prisma.domainEvent.create({
      data: {
        type: event.type,
        orgId: event.orgId ?? user?.orgId ?? null,
        siteId: event.siteId ?? null,
        entityType: event.entityType,
        entityId: event.entityId,
        actorId: user?.id ?? null,
        payload: (event.payload ?? {}) as Prisma.InputJsonValue,
      },
    });
    await this.queue.add(event.type, { ...row, payload: event.payload ?? {} }).catch((err) => {
      this.logger.warn(`Queue enqueue failed for ${event.type}: ${(err as Error).message}`);
    });
  }
}

export const EVENT_QUEUE_NAME = EVENT_QUEUE;
export const eventQueueConnection = (config: ConfigService) => {
  const url = new URL(config.get<string>('REDIS_URL') ?? 'redis://localhost:6380');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
    maxRetriesPerRequest: null,
  };
};

export const EVENT_QUEUE_CONFIG = {
  name: EVENT_QUEUE,
  // BullMQ cannot use lazyConnect; connection is owned by BullMQModule.
  defaultJobOptions: { attempts: 3, backoff: { type: 'exponential' as const, delay: 1000 }, removeOnComplete: true, removeOnFail: 50 },
};
