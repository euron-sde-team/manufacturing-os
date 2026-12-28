// Domain events: the API appends events to the `domainEvents` collection
// (and emits them to registered listeners, e.g. the worker) whenever a
// state-changing workflow completes. Events are immutable facts about what
// happened — they never change business state themselves.
// Envelope: { id, type, orgId, siteId, entityType, entityId, actorId, payload, at }
export const EVENT_TYPES = {
  WORK_ORDER_CREATED: 'work_order.created',
  WORK_ORDER_TRANSITIONED: 'work_order.transitioned',
  OPERATION_STARTED: 'operation.started',
  PRODUCTION_REPORTED: 'production.reported',
  OPERATION_COMPLETED: 'operation.completed',
  DOWNTIME_RECORDED: 'downtime.recorded',
  STOCK_RECEIVED: 'stock.received',
  STOCK_RESERVED: 'stock.reserved',
  STOCK_ISSUED: 'stock.issued',
  STOCK_ADJUSTED: 'stock.adjusted',
  INSPECTION_COMPLETED: 'inspection.completed',
  INSPECTION_FAILED: 'inspection.failed',
  NCR_DISPOSITIONED: 'ncr.dispositioned',
  CAPA_CREATED: 'capa.created',
  CAPA_VERIFIED: 'capa.verified',
  CAPA_CLOSED: 'capa.closed',
  MRP_RUN_COMPLETED: 'mrp.run_completed',
  COST_CALCULATED: 'cost.calculated',
};

const listeners = new Set();
export function onEvent(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Append an event to the store's `domainEvents` collection and notify
// listeners. Listeners must never throw into the request path — failures
// are swallowed so the primary workflow is unaffected.
export function emit(db, { type, orgId, siteId = null, entityType, entityId, actorId = null, payload = {} }) {
  const event = {
    id: `evt_${Math.random().toString(36).slice(2, 10)}`,
    type, orgId, siteId, entityType, entityId, actorId, payload,
    at: new Date().toISOString(),
  };
  if (db?.domainEvents) db.domainEvents.set(event.id, event);
  for (const fn of listeners) { try { fn(event); } catch { /* listener failure is not fatal */ } }
  return event;
}
