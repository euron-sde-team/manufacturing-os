// Pure domain rules: state machines, MRP explosion, OEE, inspection evaluation,
// costing. No I/O — unit-testable in isolation. Money in integer minor units (paise).
import { all, find, get, byId, insert, nextNumber } from './store.js';
import { WO_TRANSITIONS, PLAN_TRANSITIONS, DISPOSITIONS } from '@manufacturing-mes/shared-types';
export { WO_TRANSITIONS, PLAN_TRANSITIONS, DISPOSITIONS }; // re-exported: the domain vocabulary lives in @manufacturing-mes/shared-types
import { err, round2, num } from '@manufacturing-mes/validation';

export const fail = (msg, code = 'BAD_REQUEST', status = 400) => err(msg, status, code);

// ---------------- Work order lifecycle ----------------
export function assertWoTransition(from, to) {
  if (!(WO_TRANSITIONS[from] ?? []).includes(to)) throw err(`Work order cannot move from ${from} to ${to}`, 409, 'INVALID_TRANSITION');
}
export function woStatusHistory(db, woId) { return find(db, 'auditLogs', a => a.entityType === 'work_order' && a.entityId === woId); }

// ---------------- BOM ----------------
export function assertBomEditable(bom) {
  if (bom.status === 'RELEASED') throw err(`BOM ${bom.code} revision ${bom.revision} is released and immutable`, 409, 'BOM_IMMUTABLE');
  if (bom.status === 'OBSOLETE') throw err(`BOM ${bom.code} revision ${bom.revision} is obsolete`, 409, 'BOM_OBSOLETE');
}
// Multi-level explosion: returns [{componentId, qtyPerParent, requiredQty, level, parentId}]
export function explodeBom(db, bomHeaderId, parentQty, seen = new Set()) {
  const header = byId(db, 'bomHeaders', bomHeaderId);
  const out = [];
  for (const item of find(db, 'bomItems', i => i.bomHeaderId === bomHeaderId)) {
    const required = round2(item.qtyPerParent * (1 + (item.scrapPct ?? 0) / 100) * parentQty);
    out.push({ componentId: item.componentId, componentCode: item.componentCode, qtyPerParent: item.qtyPerParent, requiredQty: required, level: 1, parentId: header.parentProductId, bomHeaderId: header.id });
    const childBom = find(db, 'bomHeaders', h => h.parentProductId === item.componentId && h.status === 'RELEASED')[0];
    if (childBom && !seen.has(childBom.id)) {
      seen.add(childBom.id);
      for (const sub of explodeBom(db, childBom.id, required, seen)) out.push({ ...sub, level: sub.level + 1 });
    }
  }
  return out;
}

// ---------------- Plans ----------------
export function assertPlanTransition(from, to) {
  if (!(PLAN_TRANSITIONS[from] ?? []).includes(to)) throw err(`Production plan cannot move from ${from} to ${to}`, 409, 'INVALID_TRANSITION');
}

// ---------------- MRP ----------------
export function runMrp(db, { orgId, siteId, productId, quantity, dueDate }) {
  const product = byId(db, 'products', productId);
  if (product.orgId !== orgId) throw err('Product not in organization', 403, 'ORG_SCOPE_DENIED');
  const bom = find(db, 'bomHeaders', h => h.parentProductId === productId && h.orgId === orgId && h.status === 'RELEASED')[0];
  if (!bom) throw err(`No released BOM for product ${product.code}`, 422, 'NO_RELEASED_BOM');
  const routing = find(db, 'routings', r => r.productId === productId && r.orgId === orgId && r.status === 'RELEASED')[0];
  const exploded = explodeBom(db, bom.id, quantity);
  // Aggregate by component
  const agg = new Map();
  for (const e of exploded) {
    const cur = agg.get(e.componentId) ?? { componentId: e.componentId, componentCode: e.componentCode, requiredQty: 0, level: e.level };
    cur.requiredQty = round2(cur.requiredQty + e.requiredQty);
    agg.set(e.componentId, cur);
  }
  const run = insert(db, 'mrpRuns', { orgId, siteId, productId, quantity, dueDate, bomHeaderId: bom.id, routingId: routing?.id ?? null, status: 'COMPLETED' });
  const requirements = [];
  for (const a of agg.values()) {
    const onHand = stockOnHand(db, orgId, a.componentId);
    const reserved = totalReserved(db, orgId, a.componentId);
    const available = round2(Math.max(0, onHand - reserved));
    const net = round2(Math.max(0, a.requiredQty - available));
    requirements.push(insert(db, 'materialRequirements', {
      orgId, siteId, mrpRunId: run.id, componentId: a.componentId, componentCode: a.componentCode,
      grossQty: a.requiredQty, onHand, reserved, available, netQty: net, shortage: net > 0, level: a.level,
    }));
  }
  // Capacity check (infinite-capacity flag if no routing, else minutes vs 8h shifts)
  const capacity = routing ? capacityCheck(db, routing.id, quantity) : { ok: true, reason: 'No released routing; capacity not checked' };
  return { run, requirements, capacity, shortages: requirements.filter(r => r.shortage) };
}
export function capacityCheck(db, routingId, quantity) {
  const ops = find(db, 'routingOperations', o => o.routingId === routingId).sort((a, b) => a.seq - b.seq);
  const minutes = ops.reduce((s, o) => s + (o.setupMinutes ?? 0) + (o.cycleMinutes ?? 0) * quantity, 0);
  const shifts = Math.ceil(minutes / (8 * 60));
  return { ok: shifts <= 14, minutes: round2(minutes), shiftsRequired: shifts, reason: shifts <= 14 ? 'Within capacity window' : `Requires ${shifts} shifts — exceeds 14-shift planning window` };
}
// Work-centre capacity utilization: for each work centre, sum the minutes
// required by active work orders (cycle × remaining qty + setup once) against
// the 8h-shift capacity of the window (default 7 days = 3360 minutes).
export function workCenterUtilization(db, { orgId, siteId = null, windowMinutes = 3360 }) {
  const wos = find(db, 'workOrders', w => w.orgId === orgId && (!siteId || w.siteId === siteId) && ['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(w.status));
  const byWc = new Map();
  for (const wo of wos) {
    for (const op of find(db, 'workOrderOperations', o => o.workOrderId === wo.id)) {
      if (op.status === 'COMPLETED') continue;
      const mins = round2((op.setupMinutes ?? 0) + (op.cycleMinutes ?? 0) * Math.max(0, wo.quantity - wo.completedQty));
      const cur = byWc.get(op.workCenterId) ?? { workCenterId: op.workCenterId, requiredMinutes: 0, workOrders: 0 };
      cur.requiredMinutes = round2(cur.requiredMinutes + mins); cur.workOrders += 1; byWc.set(op.workCenterId, cur);
    }
  }
  return [...byWc.values()].map(r => ({ ...r, windowMinutes, utilizationPct: windowMinutes ? round2(r.requiredMinutes / windowMinutes * 100) : 0, overloaded: r.requiredMinutes > windowMinutes }));
}
// Batch-level stock: aggregate ledger movements by batchNo for one product/site.
export function batchStock(db, { orgId, productId, siteId = null }) {
  const byBatch = new Map();
  for (const m of find(db, 'stockMovements', x => x.orgId === orgId && x.productId === productId && (!siteId || x.siteId === siteId))) {
    const key = m.batchNo ?? '(unbatches)';
    const cur = byBatch.get(key) ?? { batchNo: key, qty: 0, movements: 0 };
    cur.qty = round2(cur.qty + (m.type === 'IN' ? m.qty : -m.qty)); cur.movements += 1; byBatch.set(key, cur);
  }
  return [...byBatch.values()].filter(b => b.qty !== 0).sort((a, b) => a.batchNo.localeCompare(b.batchNo));
}
// Period production analytics: reports grouped by site, with rejection/scrap rates.
export function productionAnalytics(db, { orgId, siteId = null, from = null, to = null }) {
  const inPeriod = r => r.orgId === orgId && (!siteId || r.siteId === siteId) && (!from || r.createdAt.slice(0, 10) >= from) && (!to || r.createdAt.slice(0, 10) <= to);
  const reports = find(db, 'productionReports', inPeriod);
  const bySite = new Map();
  for (const r of reports) {
    const cur = bySite.get(r.siteId) ?? { siteId: r.siteId, goodQty: 0, rejectedQty: 0, reworkQty: 0, scrapQty: 0, reports: 0 };
    cur.goodQty = round2(cur.goodQty + r.goodQty); cur.rejectedQty = round2(cur.rejectedQty + r.rejectedQty);
    cur.reworkQty = round2(cur.reworkQty + r.reworkQty); cur.scrapQty = round2(cur.scrapQty + r.scrapQty); cur.reports += 1; bySite.set(r.siteId, cur);
  }
  const rows = [...bySite.values()].map(r => { const tot = r.goodQty + r.rejectedQty + r.reworkQty + r.scrapQty; return { ...r, rejectionRate: tot ? round2(r.rejectedQty / tot * 100) : 0, scrapRate: tot ? round2(r.scrapQty / tot * 100) : 0 }; });
  const tot = rows.reduce((s, r) => s + r.goodQty + r.rejectedQty + r.reworkQty + r.scrapQty, 0);
  return { sites: rows, total: { goodQty: round2(rows.reduce((s, r) => s + r.goodQty, 0)), rejectedQty: round2(rows.reduce((s, r) => s + r.rejectedQty, 0)), scrapQty: round2(rows.reduce((s, r) => s + r.scrapQty, 0)), reports: reports.length, rejectionRate: tot ? round2(rows.reduce((s, r) => s + r.rejectedQty, 0) / tot * 100) : 0, scrapRate: tot ? round2(rows.reduce((s, r) => s + r.scrapQty, 0) / tot * 100) : 0 } };
}

// ---------------- Inventory ledger ----------------
export function stockOnHand(db, orgId, productId, siteId = null) {
  return round2(find(db, 'stockMovements', m => m.orgId === orgId && m.productId === productId && (!siteId || m.siteId === siteId))
    .reduce((s, m) => s + (m.type === 'IN' ? m.qty : -m.qty), 0));
}
export function totalReserved(db, orgId, productId, siteId = null) {
  return round2(find(db, 'reservations', r => r.orgId === orgId && r.productId === productId && r.status === 'ACTIVE' && (!siteId || r.siteId === siteId))
    .reduce((s, r) => s + r.qty, 0));
}
export function availableQty(db, orgId, productId, siteId = null) {
  return round2(Math.max(0, stockOnHand(db, orgId, productId, siteId) - totalReserved(db, orgId, productId, siteId)));
}
// Core ledger write. Returns the movement. All callers run inside withTransaction.
export function postMovement(db, { orgId, siteId, warehouseId, productId, type, qty, batchNo = null, expiryDate = null, workOrderId = null, reason = '', userId = null, refType = null, refId = null, unitCost = 0 }) {
  if (!(type === 'IN' || type === 'OUT')) throw err('Movement type must be IN or OUT');
  qty = num(qty, 'qty');
  if (qty <= 0) throw err('Movement qty must be positive');
  if (type === 'OUT' && qty > availableQty(db, orgId, productId, siteId)) {
    throw err(`Insufficient available stock for ${productId}: requested ${qty}, available ${availableQty(db, orgId, productId, siteId)}`, 422, 'INSUFFICIENT_STOCK');
  }
  const movement = insert(db, 'stockMovements', { orgId, siteId, warehouseId, productId, type, qty, batchNo, expiryDate, workOrderId, reason, userId, refType, refId, unitCost, balanceAfter: 0 });
  movement.balanceAfter = stockOnHand(db, orgId, productId, siteId);
  return movement;
}
// Simple transaction: snapshot relevant collections, roll back on throw.
const TX_COLLECTIONS = ['stockMovements', 'reservations', 'workOrders', 'workOrderOperations', 'productionReports', 'downtimeEvents', 'inspections', 'ncrs', 'capas', 'costSheets', 'auditLogs', 'productionPlans', 'mrpRuns', 'materialRequirements', 'bomHeaders', 'routings'];
export function withTransaction(db, fn) {
  const backup = Object.fromEntries(TX_COLLECTIONS.map(k => [k, JSON.stringify([...db[k].entries()])]));
  try { return fn(); } catch (e) {
    for (const [k, json] of Object.entries(backup)) db[k] = new Map(JSON.parse(json));
    throw e;
  }
}
export function audit(db, { orgId, siteId = null, actorId = null, entityType, entityId, action, fromStatus = null, toStatus = null, details = '' }) {
  return insert(db, 'auditLogs', { orgId, siteId, actorId, entityType, entityId, action, fromStatus, toStatus, details, at: new Date().toISOString() });
}

// ---------------- Shop floor / OEE ----------------
// OEE = Availability x Performance x Quality. Planned time excludes planned stops.
export function computeOee({ plannedMinutes, runtimeMinutes, downtimeMinutes, idealCycleMinutes, goodQty, totalQty }) {
  const availability = plannedMinutes > 0 ? round2(Math.max(0, (runtimeMinutes - downtimeMinutes) / plannedMinutes) * 100) : 0;
  const performance = idealCycleMinutes > 0 && runtimeMinutes > 0 ? round2(Math.min(100, (idealCycleMinutes * totalQty) / runtimeMinutes * 100)) : 0;
  const quality = totalQty > 0 ? round2((goodQty / totalQty) * 100) : 0;
  const oee = round2((availability / 100) * (performance / 100) * (quality / 100) * 100);
  return { availability, performance, quality, oee };
}

// ---------------- Quality ----------------
export function evaluateMeasurement({ target, min, max, value }) {
  const v = num(value, 'measurement');
  if (min != null && v < min) return { value: v, result: 'FAIL', reason: `${v} below minimum ${min}` };
  if (max != null && v > max) return { value: v, result: 'FAIL', reason: `${v} above maximum ${max}` };
  return { value: v, result: 'PASS', reason: 'Within acceptance range' };
}
export function evaluateInspection(plan, results) {
  const evaluated = results.map(r => {
    const param = plan.parameters.find(p => p.key === r.key);
    if (!param) throw err(`Unknown inspection parameter: ${r.key}`);
    return { ...r, ...evaluateMeasurement({ min: param.min, max: param.max, value: r.value }) };
  });
  return { results: evaluated, overall: evaluated.some(r => r.result === 'FAIL') ? 'FAIL' : 'PASS' };
}
// Statistical process control (X-bar chart): mean, standard deviation and
// control limits from inspection results for one parameter across inspections.
// Points outside mean ± 3σ are flagged as out-of-control.
export function spcChart(db, { orgId, planId, parameterKey, siteId = null }) {
  const values = [];
  for (const insp of find(db, 'inspections', i => i.orgId === orgId && i.planId === planId && (!siteId || i.siteId === siteId))) {
    for (const r of insp.results ?? []) if (r.key === parameterKey) values.push({ inspectionId: insp.id, at: insp.createdAt, value: r.value, result: r.result });
  }
  values.sort((a, b) => a.at.localeCompare(b.at));
  const n = values.length;
  const mean = n ? round2(values.reduce((s, v) => s + v.value, 0) / n) : 0;
  const stdDev = n > 1 ? round2(Math.sqrt(values.reduce((s, v) => s + (v.value - mean) ** 2, 0) / (n - 1))) : 0;
  const ucl = round2(mean + 3 * stdDev);
  const lcl = round2(mean - 3 * stdDev);
  return { planId, parameterKey, samples: values.length, mean, stdDev, lcl, ucl, points: values.map(v => ({ ...v, outOfControl: n > 1 && (v.value > ucl || v.value < lcl) })) };
}

// ---------------- Costing ----------------
// Estimates from BOM unit costs + routing labour/machine rates; actuals from
// recorded issues, reports (labour/machine hours) and scrap.
export function estimateCost(db, { productId, quantity }) {
  const bom = find(db, 'bomHeaders', h => h.parentProductId === productId && h.status === 'RELEASED')[0];
  const routing = find(db, 'routings', r => r.productId === productId && r.status === 'RELEASED')[0];
  let material = 0;
  if (bom) for (const item of find(db, 'bomItems', i => i.bomHeaderId === bom.id)) {
    const comp = get(db, 'products', item.componentId);
    material += (comp?.unitCost ?? 0) * item.qtyPerParent * (1 + (item.scrapPct ?? 0) / 100) * quantity;
  }
  let labor = 0, machine = 0;
  if (routing) for (const op of find(db, 'routingOperations', o => o.routingId === routing.id)) {
    labor += (op.laborRatePerHour ?? 0) * ((op.cycleMinutes * quantity + (op.setupMinutes ?? 0)) / 60);
    machine += (op.machineRatePerHour ?? 0) * ((op.cycleMinutes * quantity + (op.setupMinutes ?? 0)) / 60);
  }
  const overhead = round2((material + labor + machine) * 0.1);
  const total = round2(material + labor + machine + overhead);
  return { material: round2(material), labor: round2(labor), machine: round2(machine), overhead, total, unitCost: quantity ? round2(total / quantity) : 0 };
}
export function calculateActualCost(db, workOrder) {
  const issues = find(db, 'stockMovements', m => m.workOrderId === workOrder.id && m.type === 'OUT');
  const material = round2(issues.reduce((s, m) => s + m.qty * (m.unitCost ?? 0), 0));
  const reports = find(db, 'productionReports', r => r.workOrderId === workOrder.id);
  const laborHours = reports.reduce((s, r) => s + (r.laborHours ?? 0), 0);
  const machineHours = reports.reduce((s, r) => s + (r.machineHours ?? 0), 0);
  const labor = round2(laborHours * 500); // standard ₹500/hr labour rate
  const machine = round2(machineHours * 300); // standard ₹300/hr machine rate
  const scrapQty = reports.reduce((s, r) => s + (r.scrapQty ?? 0), 0);
  const overhead = round2((material + labor + machine) * 0.1);
  const total = round2(material + labor + machine + overhead);
  const good = reports.reduce((s, r) => s + (r.goodQty ?? 0), 0);
  return { material, labor, machine, overhead, total, unitCost: good ? round2(total / good) : 0, laborHours: round2(laborHours), machineHours: round2(machineHours), scrapQty, goodQty: good };
}
export function costVariance(estimated, actual) {
  return { material: round2(actual.material - estimated.material), labor: round2(actual.labor - estimated.labor), machine: round2(actual.machine - estimated.machine), overhead: round2(actual.overhead - estimated.overhead), total: round2(actual.total - estimated.total) };
}
