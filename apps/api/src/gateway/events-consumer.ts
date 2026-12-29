import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { GatewayService } from './gateway.service';
import { EVENT_QUEUE } from '../events/events.service';

interface DomainEventJob {
  id: string;
  type: string;
  orgId?: string | null;
  siteId?: string | null;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
}

/**
 * BullMQ consumer for the `domain-events` queue (the API-side mirror of
 * apps/worker). Publishes each event to socket.io rooms. Jobs are
 * idempotent by construction: the row was already persisted by
 * EventsService, and republishing only re-notifies clients.
 */
@Processor(EVENT_QUEUE)
@Injectable()
export class EventsConsumer extends WorkerHost {
  private readonly logger = new Logger(EventsConsumer.name);

  constructor(private readonly gateway: GatewayService) {
    super();
  }

  async process(job: Job<DomainEventJob>): Promise<void> {
    this.logger.debug(`Processing event job ${job.id} (${job.name})`);
    try {
      this.gateway.publish(job.data);
      this.logger.debug(`Event job ${job.id} completed`);
    } catch (err) {
      this.logger.error(`Event job ${job.id} failed: ${(err as Error).message}`);
      throw err;
    }
  }
}
