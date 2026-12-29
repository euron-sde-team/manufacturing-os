// Pure event handling for the domain-events worker — ported from the v1
// apps/worker/index.js handleEvent. Never throws: notification failures must
// never break the worker loop.
const IMPORTANT = new Set(['inspection.failed', 'downtime.recorded', 'work_order.transitioned']);

export function handleEvent(event) {
  if (!event || typeof event.type !== 'string') return;
  if (IMPORTANT.has(event.type)) {
    console.log(
      `[worker] ${event.type} org=${event.orgId ?? '-'} site=${event.siteId ?? '-'} entity=${event.entityType}:${event.entityId}`,
    );
  }
}
