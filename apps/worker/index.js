// Background worker: consumes domain events from the BullMQ `domain-events`
// queue (produced by the API's EventsService) and performs out-of-band work —
// notifications, audit enrichment, future integrations.
//
// Usage: npm --workspace @mos/worker start   (or: node apps/worker/index.js)
// Requires Redis (REDIS_URL, default redis://localhost:6380).
import { Worker } from 'bullmq';
import { handleEvent } from './handle-event.js';

export { handleEvent } from './handle-event.js';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6380');

export const workerConnection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
  password: redisUrl.password || undefined,
  maxRetriesPerRequest: null,
};

export const EVENT_QUEUE = 'domain-events';

export function createWorker() {
  return new Worker(
    EVENT_QUEUE,
    async (job) => {
      // Jobs are idempotent: the DomainEvent row was already persisted by the
      // API before enqueueing. A retry only re-runs notification handling.
      handleEvent(job.data);
    },
    { connection: workerConnection, concurrency: 5 },
  );
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/'))) {
  const worker = createWorker();
  worker.on('completed', (job) => console.log(`[worker] job ${job.id} completed`));
  worker.on('failed', (job, err) => console.error(`[worker] job ${job?.id} failed: ${err.message}`));
  console.log(`[worker] consuming ${EVENT_QUEUE} from ${redisUrl.host}:${redisUrl.port}`);
  const shutdown = async () => {
    await worker.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
