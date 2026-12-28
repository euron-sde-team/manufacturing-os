// Background worker: consumes domain events from the API and performs
// out-of-band work — notifications, audit enrichment, future integrations.
// In this zero-dependency build the API imports this module (see below) so
// events are processed in-process; run it standalone for the polling fallback
// over the persisted `domainEvents` collection.
//
// Usage: node apps/worker/index.js [dbFile]
// Standalone mode replays events written by the API process.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onEvent } from '@manufacturing-mes/domain-events';

const dbFile = process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'db.json');

export function handleEvent(event) {
  // Notifications are deliberately minimal: a real deployment would enqueue
  // e.g. Slack/email/webhook per org preference here. Never throw.
  const important = new Set(['inspection.failed', 'downtime.recorded', 'work_order.transitioned']);
  if (important.has(event.type)) {
    console.log(`[worker] ${event.type} org=${event.orgId} site=${event.siteId ?? '-'} entity=${event.entityType}:${event.entityId}`);
  }
}

// In-process mode: the API may import { handleEvent } / register with onEvent.
export function register() { return onEvent(handleEvent); }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  register();
  let cursor = 0;
  console.log(`[worker] polling ${dbFile} for domain events`);
  setInterval(() => {
    try {
      if (!fs.existsSync(dbFile)) return;
      const data = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
      const events = data.collections?.domainEvents ?? [];
      if (events.length > cursor) {
        for (const e of events.slice(cursor)) handleEvent(e);
        cursor = events.length;
      }
    } catch (err) { console.error('[worker] poll failed:', err.message); }
  }, 2000);
}
