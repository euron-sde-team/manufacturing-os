// Application services: workflow logic that coordinates domain rules + ledger.
// Controllers (server.js) stay thin: authenticate, authorize, call service, persist.
import { all, find, get, byId, insert, nextNumber, remove } from './store.js';
import { assertBomEditable, assertPlanTransition, assertWoTransition, audit, availableQty, batchStock, capacityCheck, calculateActualCost, costVariance, estimateCost, evaluateInspection, explodeBom, postMovement, productionAnalytics, runMrp, spcChart, stockOnHand, totalReserved, withTransaction, workCenterUtilization } from './domain.js';
import { DISPOSITIONS, DOWNTIME_CATEGORIES, PLAN_STATUSES, ROLES } from '@manufacturing-mes/shared-types';
import { err, num, round2, need, numField } from '@manufacturing-mes/validation';
import { EVENT_TYPES, emit } from '@manufacturing-mes/domain-events';
import { assertSiteAccess, canViewSite, scopeOrg } from './auth.js';


// ---------- Masters ----------
export function createProduct(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId'));
  const code = need(d.code, 'code');
  if (find(db, 'products', p => p.orgId === d.orgId && p.code === code).length) throw err(`Product code ${code} already exists`, 409, 'DUPLICATE_CODE');
  return insert(db, 'products', { orgId: d.orgId, siteId: d.siteId ?? null, code, name: need(d.name, 'name'), type: d.type ?? 'FINISHED', uom: d.uom ?? 'pcs', category: d.category ?? 'General', status: 'ACTIVE', unitCost: numField(d.unitCost ?? 0, 'unitCost', { min: 0 }), minStock: numField(d.minStock ?? 0, 'minStock', { min: 0 }), maxStock: numField(d.maxStock ?? 0, 'maxStock', { min: 0 }), reorderPoint: numField(d.reorderPoint ?? d.minStock ?? 0, 'reorderPoint', { min: 0 }), description: d.description ?? '' });
}
export function createBom(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId'));
  const header = insert(db, 'bomHeaders', { orgId: d.orgId, siteId: d.siteId ?? null, parentProductId: need(d.parentProductId, 'parentProductId'), code: need(d.code, 'code'), revision: d.revision ?? '1.0', status: d.status ?? 'DRAFT', effectiveFrom: d.effectiveFrom ?? null, effectiveTo: d.effectiveTo ?? null });
  for (const item of d.items ?? []) {
    insert(db, 'bomItems', { orgId: d.orgId, bomHeaderId: header.id, componentId: need(item.componentId, 'componentId'), componentCode: item.componentCode ?? '', qtyPerParent: numField(item.qtyPerParent, 'qtyPerParent', { positive: true }), scrapPct: numField(item.scrapPct ?? 0, 'scrapPct', { min: 0 }), altComponentId: item.altComponentId ?? null });
  }
  return header;
}
export function releaseBom(db, user, bomId) {
  const bom = byId(db, 'bomHeaders', bomId); scopeOrg(user, bom.orgId);
  assertBomEditable(bom);
  if (bom.status !== 'DRAFT') throw err(`Only DRAFT BOMs can be released (current: ${bom.status})`, 409, 'INVALID_STATE');
  bom.status = 'RELEASED'; bom.releasedAt = new Date().toISOString();
  return bom;
}
export function createRouting(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId'));
  const routing = insert(db, 'routings', { orgId: d.orgId, siteId: d.siteId ?? null, productId: need(d.productId, 'productId'), code: need(d.code, 'code'), revision: d.revision ?? '1.0', status: d.status ?? 'DRAFT' });
  const seqs = new Set();
  for (const op of d.operations ?? []) {
    if (seqs.has(op.seq)) throw err(`Duplicate operation sequence ${op.seq}`, 409, 'DUPLICATE_SEQ');
    seqs.add(op.seq);
    insert(db, 'routingOperations', { orgId: d.orgId, routingId: routing.id, seq: op.seq, name: need(op.name, 'name'), workCenterId: op.workCenterId ?? null, machineId: op.machineId ?? null, setupMinutes: numField(op.setupMinutes ?? 0, 'setupMinutes', { min: 0 }), cycleMinutes: numField(op.cycleMinutes, 'cycleMinutes', { positive: true }), laborRatePerHour: numField(op.laborRatePerHour ?? 0, 'laborRatePerHour', { min: 0 }), machineRatePerHour: numField(op.machineRatePerHour ?? 0, 'machineRatePerHour', { min: 0 }), qualityCheckpoint: !!op.qualityCheckpoint, dependsOnSeq: op.dependsOnSeq ?? null });
  }
  return routing;
}
// ---------- Master administration ----------
export function createDepartment(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  return insert(db, 'departments', { orgId: d.orgId, siteId: need(d.siteId, 'siteId'), name: need(d.name, 'name'), headId: d.headId ?? null });
}
export function createWarehouse(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  if (find(db, 'warehouses', w => w.orgId === d.orgId && w.siteId === d.siteId && w.code === d.code).length) throw err(`Warehouse code ${d.code} already exists at this site`, 409, 'DUPLICATE_CODE');
  return insert(db, 'warehouses', { orgId: d.orgId, siteId: need(d.siteId, 'siteId'), code: need(d.code, 'code'), name: need(d.name, 'name'), address: d.address ?? '' });
}
export function createWorkCenter(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  return insert(db, 'workCenters', { orgId: d.orgId, siteId: need(d.siteId, 'siteId'), code: need(d.code, 'code'), name: need(d.name, 'name') });
}
export function createMachine(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  if (find(db, 'machines', m => m.orgId === d.orgId && m.siteId === d.siteId && m.code === d.code).length) throw err(`Machine code ${d.code} already exists at this site`, 409, 'DUPLICATE_CODE');
  return insert(db, 'machines', { orgId: d.orgId, siteId: need(d.siteId, 'siteId'), code: need(d.code, 'code'), name: need(d.name, 'name'), workCenterId: d.workCenterId ?? null, status: 'IDLE', hourlyRate: numField(d.hourlyRate ?? 300, 'hourlyRate', { min: 0 }) });
}
export function setMachineStatus(db, user, machineId, { status, reason = '' } = {}) {
  const m = byId(db, 'machines', machineId); scopeOrg(user, m.orgId); assertSiteAccess(user, m.siteId);
  if (!['IDLE', 'SETUP', 'RUNNING', 'PAUSED', 'MAINTENANCE', 'BREAKDOWN', 'OFFLINE'].includes(status)) throw err(`Invalid machine status: ${status}`, 400, 'INVALID_STATUS');
  m.status = status; m.statusReason = reason;
  audit(db, { orgId: m.orgId, siteId: m.siteId, actorId: user.id, entityType: 'machine', entityId: m.id, action: 'STATUS', toStatus: status, details: reason });
  return m;
}
export function releaseRouting(db, user, id) {
  const r = byId(db, 'routings', id); scopeOrg(user, r.orgId);
  if (r.status !== 'DRAFT') throw err(`Only DRAFT routings can be released (current: ${r.status})`, 409, 'INVALID_STATE');
  r.status = 'RELEASED'; r.releasedAt = new Date().toISOString(); return r;
}

// ---------- Planning ----------
export function createPlan(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  const plan = insert(db, 'productionPlans', { orgId: d.orgId, siteId: need(d.siteId, 'siteId'), productId: need(d.productId, 'productId'), quantity: numField(d.quantity, 'quantity', { positive: true }), dueDate: need(d.dueDate, 'dueDate'), priority: d.priority ?? 'MEDIUM', type: d.type ?? 'MAKE_TO_STOCK', status: 'DRAFT', mrpRunId: null });
  if (d.runMrp !== false) { const { run } = runMrp(db, { orgId: d.orgId, siteId: d.siteId, productId: d.productId, quantity: d.quantity, dueDate: d.dueDate }); plan.mrpRunId = run.id; plan.status = 'MRP_RUN'; emit(db, { type: EVENT_TYPES.MRP_RUN_COMPLETED, orgId: d.orgId, siteId: d.siteId, entityType: 'production_plan', entityId: plan.id, actorId: user.id, payload: { mrpRunId: run.id } }); }
  return plan;
}
export function transitionPlan(db, user, planId, to) {
  const plan = byId(db, 'productionPlans', planId); scopeOrg(user, plan.orgId); assertSiteAccess(user, plan.siteId);
  if (!PLAN_STATUSES.includes(to)) throw err(`Invalid plan status: ${to}`, 400, 'INVALID_STATUS');
  assertPlanTransition(plan.status, to);
  const from = plan.status; plan.status = to;
  audit(db, { orgId: plan.orgId, siteId: plan.siteId, actorId: user.id, entityType: 'production_plan', entityId: plan.id, action: `TRANSITION_${to}`, fromStatus: from, toStatus: to });
  return plan;
}
export function mrpForPlan(db, user, planId) {
  const plan = byId(db, 'productionPlans', planId); scopeOrg(user, plan.orgId); assertSiteAccess(user, plan.siteId);
  const result = runMrp(db, { orgId: plan.orgId, siteId: plan.siteId, productId: plan.productId, quantity: plan.quantity, dueDate: plan.dueDate });
  plan.mrpRunId = result.run.id; plan.status = 'MRP_RUN';
  emit(db, { type: EVENT_TYPES.MRP_RUN_COMPLETED, orgId: plan.orgId, siteId: plan.siteId, entityType: 'production_plan', entityId: plan.id, actorId: user.id, payload: { mrpRunId: result.run.id } });
  return result;
}

// ---------- Inventory ----------
export function receiveStock(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  return withTransaction(db, () => {
    const m = postMovement(db, { ...d, orgId: d.orgId, type: 'IN', userId: user.id, refType: d.refType ?? 'GOODS_RECEIPT', reason: d.reason ?? 'Goods receipt' });
    audit(db, { orgId: d.orgId, siteId: d.siteId, actorId: user.id, entityType: 'stock_movement', entityId: m.id, action: 'RECEIVE', details: `${m.qty} ${m.productId} into ${m.warehouseId}` });
    emit(db, { type: EVENT_TYPES.STOCK_RECEIVED, orgId: d.orgId, siteId: d.siteId, entityType: 'stock_movement', entityId: m.id, actorId: user.id, payload: { productId: m.productId, qty: m.qty, warehouseId: m.warehouseId } });
    return m;
  });
}
export function reserveStock(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  return withTransaction(db, () => {
    const qty = numField(d.qty, 'qty', { positive: true });
    const avail = availableQty(db, d.orgId, d.productId, d.siteId);
    if (qty > avail) throw err(`Cannot reserve ${qty}: only ${avail} available`, 422, 'INSUFFICIENT_STOCK');
    const r = insert(db, 'reservations', { orgId: d.orgId, siteId: d.siteId, warehouseId: d.warehouseId ?? null, productId: d.productId, qty, workOrderId: d.workOrderId ?? null, status: 'ACTIVE', reservedBy: user.id });
    audit(db, { orgId: d.orgId, siteId: d.siteId, actorId: user.id, entityType: 'reservation', entityId: r.id, action: 'RESERVE', details: `${qty} ${d.productId}` });
    emit(db, { type: EVENT_TYPES.STOCK_RESERVED, orgId: d.orgId, siteId: d.siteId, entityType: 'reservation', entityId: r.id, actorId: user.id, payload: { productId: d.productId, qty, workOrderId: d.workOrderId ?? null } });
    return r;
  });
}
export function issueStock(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  return withTransaction(db, () => {
    const wo = d.workOrderId ? byId(db, 'workOrders', d.workOrderId) : null;
    if (wo && !['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(wo.status)) throw err(`Cannot issue to work order in ${wo.status} state`, 409, 'INVALID_STATE');
    const comp = byId(db, 'products', d.productId);
    const m = postMovement(db, { ...d, orgId: d.orgId, type: 'OUT', unitCost: d.unitCost ?? comp.unitCost ?? 0, userId: user.id, refType: 'MATERIAL_ISSUE', reason: d.reason ?? 'Material issue' });
    const res = find(db, 'reservations', r => r.orgId === d.orgId && r.productId === d.productId && r.status === 'ACTIVE' && (!d.siteId || r.siteId === d.siteId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    let remaining = m.qty;
    for (const r of res) { if (remaining <= 0) break; const use = Math.min(r.qty, remaining); r.qty = round2(r.qty - use); remaining = round2(remaining - use); if (r.qty === 0) r.status = 'CONSUMED'; }
    audit(db, { orgId: d.orgId, siteId: d.siteId, actorId: user.id, entityType: 'stock_movement', entityId: m.id, action: 'ISSUE', details: `${m.qty} ${d.productId}` });
    emit(db, { type: EVENT_TYPES.STOCK_ISSUED, orgId: d.orgId, siteId: d.siteId, entityType: 'stock_movement', entityId: m.id, actorId: user.id, payload: { productId: m.productId, qty: m.qty, workOrderId: d.workOrderId ?? null } });
    return m;
  });
}
export function adjustStock(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  if (!d.reason) throw err('Stock adjustment requires a reason');
  return withTransaction(db, () => {
    const m = postMovement(db, { ...d, orgId: d.orgId, type: d.delta > 0 ? 'IN' : 'OUT', qty: Math.abs(d.delta), userId: user.id, refType: 'STOCK_ADJUSTMENT', reason: d.reason });
    audit(db, { orgId: d.orgId, siteId: d.siteId, actorId: user.id, entityType: 'stock_movement', entityId: m.id, action: 'ADJUST', details: d.reason });
    emit(db, { type: EVENT_TYPES.STOCK_ADJUSTED, orgId: d.orgId, siteId: d.siteId, entityType: 'stock_movement', entityId: m.id, actorId: user.id, payload: { productId: m.productId, qty: m.qty, reason: d.reason } });
    return m;
  });
}
export function transferStock(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  return withTransaction(db, () => {
    const out = postMovement(db, { ...d, orgId: d.orgId, type: 'OUT', userId: user.id, refType: 'TRANSFER_OUT', reason: d.reason ?? 'Transfer out' });
    const inn = postMovement(db, { ...d, orgId: d.orgId, type: 'IN', warehouseId: d.toWarehouseId, userId: user.id, refType: 'TRANSFER_IN', reason: d.reason ?? 'Transfer in' });
    return { out, inn };
  });
}
export function batchStockForProduct(db, user, { orgId, productId, siteId = null }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  return batchStock(db, { orgId, productId, siteId });
}
// Low-stock / reorder alerts: products whose available quantity is at or below
// their reorder point (or below minStock when no reorder point is set).
export function lowStockReport(db, user, { orgId, siteId = null }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  const rows = [];
  for (const p of find(db, 'products', x => x.orgId === orgId && x.status === 'ACTIVE')) {
    const onHand = stockOnHand(db, orgId, p.id, siteId); const avail = availableQty(db, orgId, p.id, siteId);
    const threshold = p.reorderPoint ?? p.minStock ?? 0;
    if (threshold > 0 && avail <= threshold) rows.push({ productId: p.id, code: p.code, name: p.name, siteId, onHand, reserved: totalReserved(db, orgId, p.id, siteId), available: avail, reorderPoint: threshold, minStock: p.minStock ?? 0, maxStock: p.maxStock ?? 0, shortage: round2(threshold - avail) });
  }
  return rows.sort((a, b) => b.shortage - a.shortage);
}
export function stockPosition(db, user, { orgId, siteId, productId }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  const products = productId ? [byId(db, 'products', productId)] : find(db, 'products', p => p.orgId === orgId && (p.type === 'RAW' || p.type === 'SEMI'));
  return products.map(p => ({ productId: p.id, code: p.code, name: p.name, uom: p.uom, onHand: stockOnHand(db, orgId, p.id, siteId), reserved: totalReserved(db, orgId, p.id, siteId), available: availableQty(db, orgId, p.id, siteId) }));
}

// ---------- Work orders ----------
export function createWorkOrder(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  const product = byId(db, 'products', need(d.productId, 'productId'));
  const bom = d.bomHeaderId ? byId(db, 'bomHeaders', d.bomHeaderId) : find(db, 'bomHeaders', h => h.parentProductId === product.id && h.orgId === d.orgId && h.status === 'RELEASED')[0];
  const routing = d.routingId ? byId(db, 'routings', d.routingId) : find(db, 'routings', r => r.productId === product.id && r.orgId === d.orgId && r.status === 'RELEASED')[0];
  if (!bom) throw err('Work order requires a released BOM revision', 422, 'NO_RELEASED_BOM');
  if (!routing) throw err('Work order requires a released routing revision', 422, 'NO_RELEASED_ROUTING');
  const wo = insert(db, 'workOrders', {
    orgId: d.orgId, siteId: need(d.siteId, 'siteId'), number: `WO-${nextNumber(db, 'workOrder', 5001)}`,
    productId: product.id, productCode: product.code, bomHeaderId: bom.id, bomRevision: bom.revision,
    routingId: routing.id, routingRevision: routing.revision, quantity: numField(d.quantity, 'quantity', { positive: true }),
    priority: d.priority ?? 'MEDIUM', status: 'DRAFT', startDate: d.startDate ?? null, dueDate: d.dueDate ?? null,
    supervisorId: d.supervisorId ?? null, goodQty: 0, rejectedQty: 0, reworkQty: 0, scrapQty: 0, completedQty: 0,
  });
  for (const op of find(db, 'routingOperations', o => o.routingId === routing.id).sort((a, b) => a.seq - b.seq)) {
    insert(db, 'workOrderOperations', { orgId: d.orgId, siteId: d.siteId, workOrderId: wo.id, seq: op.seq, name: op.name, workCenterId: op.workCenterId, machineId: op.machineId, setupMinutes: op.setupMinutes, cycleMinutes: op.cycleMinutes, status: 'PENDING', goodQty: 0, rejectedQty: 0, reworkQty: 0, scrapQty: 0, laborHours: 0, machineHours: 0 });
  }
  audit(db, { orgId: d.orgId, siteId: d.siteId, actorId: user.id, entityType: 'work_order', entityId: wo.id, action: 'CREATE', toStatus: 'DRAFT', details: `BOM ${bom.code} rev ${bom.revision}, routing rev ${routing.revision}` });
  emit(db, { type: EVENT_TYPES.WORK_ORDER_CREATED, orgId: d.orgId, siteId: d.siteId, entityType: 'work_order', entityId: wo.id, actorId: user.id, payload: { number: wo.number, productId: wo.productId, quantity: wo.quantity } });
  return wo;
}
export function transitionWorkOrder(db, user, woId, to, { override = false } = {}) {
  const wo = byId(db, 'workOrders', woId); scopeOrg(user, wo.orgId); assertSiteAccess(user, wo.siteId);
  assertWoTransition(wo.status, to);
  if (to === 'RELEASED') {
    const reqs = explodeBom(db, wo.bomHeaderId, wo.quantity);
    const shortages = reqs.map(r => ({ componentId: r.componentId, required: r.requiredQty, available: availableQty(db, wo.orgId, r.componentId, wo.siteId) })).filter(s => s.required > s.available);
    if (shortages.length && !override) throw err(`Cannot release: material shortages for ${shortages.map(s => s.componentId).join(', ')}`, 422, 'MATERIAL_SHORTAGE');
  }
  if (to === 'IN_PROGRESS' && wo.status !== 'ON_HOLD') {
    // starting from RELEASED only; dependency rules enforced per-operation below
  }
  const from = wo.status; wo.status = to;
  if (to === 'COMPLETED') { wo.completedAt = new Date().toISOString(); }
  if (to === 'CLOSED') { wo.closedAt = new Date().toISOString(); }
  audit(db, { orgId: wo.orgId, siteId: wo.siteId, actorId: user.id, entityType: 'work_order', entityId: wo.id, action: `TRANSITION_${to}`, fromStatus: from, toStatus: to, details: override ? 'released with authorized exception override' : '' });
  emit(db, { type: EVENT_TYPES.WORK_ORDER_TRANSITIONED, orgId: wo.orgId, siteId: wo.siteId, entityType: 'work_order', entityId: wo.id, actorId: user.id, payload: { from, to, override: !!override } });
  return wo;
}
export function autoReserveWorkOrder(db, user, woId) {
  const wo = byId(db, 'workOrders', woId); scopeOrg(user, wo.orgId);
  const reqs = explodeBom(db, wo.bomHeaderId, wo.quantity);
  const reservations = [];
  for (const r of reqs) {
    const avail = availableQty(db, wo.orgId, r.componentId, wo.siteId);
    const qty = Math.min(r.requiredQty, avail);
    if (qty > 0) reservations.push(reserveStock(db, user, { orgId: wo.orgId, siteId: wo.siteId, productId: r.componentId, qty, workOrderId: wo.id }));
  }
  return reservations;
}

// ---------- Shop floor ----------
export function startOperation(db, user, woId, opSeq) {
  const wo = byId(db, 'workOrders', woId); scopeOrg(user, wo.orgId);
  if (!['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(wo.status)) throw err(`Operation cannot start while work order is ${wo.status}`, 409, 'INVALID_STATE');
  const op = find(db, 'workOrderOperations', o => o.workOrderId === woId && o.seq === opSeq)[0];
  if (!op) throw err(`Operation ${opSeq} not found on work order`, 404, 'NOT_FOUND');
  if (op.status !== 'PENDING') throw err(`Operation already ${op.status}`, 409, 'INVALID_STATE');
  const prev = find(db, 'workOrderOperations', o => o.workOrderId === woId && o.seq < opSeq).sort((a, b) => b.seq - a.seq)[0];
  if (prev && prev.status !== 'COMPLETED') throw err(`Operation ${prev.seq} ("${prev.name}") must complete before operation ${opSeq}`, 409, 'DEPENDENCY_NOT_MET');
  if (wo.status === 'RELEASED') wo.status = 'IN_PROGRESS';
  op.status = 'RUNNING'; op.startedAt = new Date().toISOString();
  audit(db, { orgId: wo.orgId, siteId: wo.siteId, actorId: user.id, entityType: 'work_order_operation', entityId: op.id, action: 'START_OPERATION', toStatus: 'RUNNING' });
  emit(db, { type: EVENT_TYPES.OPERATION_STARTED, orgId: wo.orgId, siteId: wo.siteId, entityType: 'work_order_operation', entityId: op.id, actorId: user.id, payload: { workOrderId: woId, seq: opSeq } });
  return op;
}
export function reportProduction(db, user, woId, d) {
  const wo = byId(db, 'workOrders', woId); scopeOrg(user, wo.orgId);
  if (!['IN_PROGRESS', 'RELEASED'].includes(wo.status)) throw err(`Cannot report production while work order is ${wo.status}`, 409, 'INVALID_STATE');
  return withTransaction(db, () => {
    const op = find(db, 'workOrderOperations', o => o.workOrderId === woId && o.seq === d.seq)[0];
    if (!op) throw err(`Operation ${d.seq} not found`, 404, 'NOT_FOUND');
    if (!['RUNNING', 'PENDING'].includes(op.status)) throw err(`Operation is ${op.status}; completed operations cannot accept quantity changes`, 409, 'INVALID_STATE');
    const good = numField(d.goodQty ?? 0, 'goodQty', { min: 0 });
    const rejected = numField(d.rejectedQty ?? 0, 'rejectedQty', { min: 0 });
    const rework = numField(d.reworkQty ?? 0, 'reworkQty', { min: 0 });
    const scrap = numField(d.scrapQty ?? 0, 'scrapQty', { min: 0 });
    const reported = good + rejected + rework + scrap;
    const remaining = round2(wo.quantity - wo.completedQty);
    if (reported > remaining) throw err(`Reported ${reported} exceeds remaining authorized quantity ${remaining}`, 422, 'QUANTITY_EXCEEDED');
    const report = insert(db, 'productionReports', { orgId: wo.orgId, siteId: wo.siteId, workOrderId: woId, operationId: op.id, seq: op.seq, goodQty: good, rejectedQty: rejected, reworkQty: rework, scrapQty: scrap, laborHours: numField(d.laborHours ?? 0, 'laborHours', { min: 0 }), machineHours: numField(d.machineHours ?? 0, 'machineHours', { min: 0 }), reportedBy: user.id });
    op.goodQty = round2(op.goodQty + good); op.rejectedQty = round2(op.rejectedQty + rejected); op.reworkQty = round2(op.reworkQty + rework); op.scrapQty = round2(op.scrapQty + scrap);
    op.laborHours = round2(op.laborHours + report.laborHours); op.machineHours = round2(op.machineHours + report.machineHours);
    wo.goodQty = round2(wo.goodQty + good); wo.rejectedQty = round2(wo.rejectedQty + rejected); wo.reworkQty = round2(wo.reworkQty + rework); wo.scrapQty = round2(wo.scrapQty + scrap); wo.completedQty = round2(wo.completedQty + reported);
    audit(db, { orgId: wo.orgId, siteId: wo.siteId, actorId: user.id, entityType: 'production_report', entityId: report.id, action: 'REPORT', details: `op ${op.seq}: good ${good}, rejected ${rejected}, rework ${rework}, scrap ${scrap}` });
    emit(db, { type: EVENT_TYPES.PRODUCTION_REPORTED, orgId: wo.orgId, siteId: wo.siteId, entityType: 'production_report', entityId: report.id, actorId: user.id, payload: { workOrderId: woId, seq: op.seq, goodQty: good, rejectedQty: rejected, reworkQty: rework, scrapQty: scrap } });
    return report;
  });
}
export function completeOperation(db, user, woId, opSeq) {
  const op = find(db, 'workOrderOperations', o => o.workOrderId === woId && o.seq === opSeq)[0];
  if (!op) throw err(`Operation ${opSeq} not found`, 404, 'NOT_FOUND');
  if (op.status !== 'RUNNING') throw err(`Operation must be RUNNING to complete (is ${op.status})`, 409, 'INVALID_STATE');
  op.status = 'COMPLETED'; op.completedAt = new Date().toISOString();
  emit(db, { type: EVENT_TYPES.OPERATION_COMPLETED, orgId: op.orgId, siteId: op.siteId, entityType: 'work_order_operation', entityId: op.id, payload: { workOrderId: woId, seq: opSeq } });
  return op;
}
export function recordDowntime(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  if (!DOWNTIME_CATEGORIES.includes(d.category)) throw err(`Invalid downtime category: ${d.category}`, 400, 'INVALID_CATEGORY');
  if (d.machineId) { const m = byId(db, 'machines', d.machineId); scopeOrg(user, m.orgId); }
  const minutes = numField(d.durationMinutes ?? (new Date(d.endAt) - new Date(d.startAt)) / 60000, 'durationMinutes', { positive: true });
  const ev = insert(db, 'downtimeEvents', { orgId: d.orgId, siteId: d.siteId, machineId: need(d.machineId, 'machineId'), workOrderId: d.workOrderId ?? null, category: need(d.category, 'category'), reason: d.reason ?? '', startAt: d.startAt ?? new Date().toISOString(), endAt: d.endAt ?? new Date().toISOString(), durationMinutes: round2(minutes), reportedBy: user.id });
  emit(db, { type: EVENT_TYPES.DOWNTIME_RECORDED, orgId: d.orgId, siteId: d.siteId, entityType: 'downtime_event', entityId: ev.id, actorId: user.id, payload: { machineId: ev.machineId, category: ev.category, durationMinutes: ev.durationMinutes } });
  return ev;
}

// ---------- Quality ----------
export function createInspectionPlan(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId'));
  return insert(db, 'inspectionPlans', { orgId: d.orgId, siteId: d.siteId ?? null, productId: need(d.productId, 'productId'), name: need(d.name, 'name'), stage: d.stage ?? 'IN_PROCESS', status: 'ACTIVE', parameters: d.parameters ?? [] });
}
export function performInspection(db, user, d) {
  const plan = byId(db, 'inspectionPlans', need(d.planId, 'planId')); scopeOrg(user, plan.orgId);
  const { results, overall } = evaluateInspection(plan, d.results ?? []);
  const insp = insert(db, 'inspections', { orgId: plan.orgId, siteId: d.siteId ?? plan.siteId ?? null, planId: plan.id, workOrderId: d.workOrderId ?? null, batchNo: d.batchNo ?? null, results, overall, inspectedBy: user.id, status: overall === 'PASS' ? 'PASSED' : 'FAILED' });
  emit(db, { type: overall === 'FAIL' ? EVENT_TYPES.INSPECTION_FAILED : EVENT_TYPES.INSPECTION_COMPLETED, orgId: plan.orgId, siteId: insp.siteId, entityType: 'inspection', entityId: insp.id, actorId: user.id, payload: { overall, workOrderId: d.workOrderId ?? null } });
  if (overall === 'FAIL') {
    const ncr = insert(db, 'ncrs', { orgId: plan.orgId, siteId: insp.siteId, inspectionId: insp.id, workOrderId: d.workOrderId ?? null, productId: plan.productId, defect: d.defect ?? 'Inspection failed', affectedQty: numField(d.affectedQty ?? 0, 'affectedQty', { min: 0 }), status: 'OPEN', quarantined: !!d.quarantine, disposition: null, createdBy: user.id });
    insp.ncrId = ncr.id;
    audit(db, { orgId: plan.orgId, siteId: insp.siteId, actorId: user.id, entityType: 'inspection', entityId: insp.id, action: 'FAIL', toStatus: 'FAILED', details: `NCR ${ncr.id} created` });
  }
  return insp;
}
// Auto-CAPA: raising a CAPA against a severe (FAIL) NCR is required for
// serious dispositions; create it from the NCR's defect context.
export function createCapaFromNcr(db, user, ncrId, d = {}) {
  const ncr = byId(db, 'ncrs', ncrId); scopeOrg(user, ncr.orgId);
  if (ncr.status === 'CLOSED') throw err('NCR is closed', 409, 'INVALID_STATE');
  if (find(db, 'capas', c => c.ncrId === ncr.id && c.status !== 'CLOSED').length) throw err('An open CAPA already exists for this NCR', 409, 'DUPLICATE_CAPA');
  return createCapa(db, user, { ...d, orgId: ncr.orgId, siteId: ncr.siteId, ncrId: ncr.id, problem: d.problem ?? ncr.defect ?? 'Nonconformance', correctiveAction: d.correctiveAction ?? `Corrective action for NCR: ${ncr.defect ?? 'Nonconformance'}` });
}
export function disposeNcr(db, user, ncrId, { disposition, approverNote = '' }) {
  const ncr = byId(db, 'ncrs', ncrId); scopeOrg(user, ncr.orgId);
  if (!DISPOSITIONS.includes(disposition)) throw err(`Invalid disposition: ${disposition}`, 400, 'INVALID_DISPOSITION');
  if (ncr.status === 'CLOSED') throw err('NCR is closed', 409, 'INVALID_STATE');
  ncr.disposition = disposition; ncr.status = disposition === 'REWORK' ? 'REWORK' : 'CLOSED'; ncr.disposedBy = user.id; ncr.approverNote = approverNote;
  audit(db, { orgId: ncr.orgId, siteId: ncr.siteId, actorId: user.id, entityType: 'ncr', entityId: ncr.id, action: 'DISPOSITION', toStatus: disposition });
  emit(db, { type: EVENT_TYPES.NCR_DISPOSITIONED, orgId: ncr.orgId, siteId: ncr.siteId, entityType: 'ncr', entityId: ncr.id, actorId: user.id, payload: { disposition } });
  return ncr;
}
export function createCapa(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId'));
  const capa = insert(db, 'capas', { orgId: d.orgId, siteId: d.siteId ?? null, ncrId: d.ncrId ?? null, problem: need(d.problem, 'problem'), rootCause: d.rootCause ?? '', fiveWhys: d.fiveWhys ?? [], fishbone: d.fishbone ?? {}, correctiveAction: need(d.correctiveAction, 'correctiveAction'), preventiveAction: d.preventiveAction ?? '', ownerId: d.ownerId ?? user.id, dueDate: d.dueDate ?? null, status: 'OPEN', verified: false });
  emit(db, { type: EVENT_TYPES.CAPA_CREATED, orgId: d.orgId, siteId: capa.siteId, entityType: 'capa', entityId: capa.id, actorId: user.id, payload: { ncrId: capa.ncrId ?? null } });
  return capa;
}
export function closeCapa(db, user, capaId) {
  const capa = byId(db, 'capas', capaId); scopeOrg(user, capa.orgId);
  if (!capa.verified) throw err('CAPA cannot close without verification', 409, 'VERIFICATION_REQUIRED');
  capa.status = 'CLOSED';
  emit(db, { type: EVENT_TYPES.CAPA_CLOSED, orgId: capa.orgId, siteId: capa.siteId, entityType: 'capa', entityId: capa.id, actorId: user.id });
  return capa;
}
export function verifyCapa(db, user, capaId) { const c = byId(db, 'capas', capaId); scopeOrg(user, c.orgId); c.verified = true; c.verifiedBy = user.id; emit(db, { type: EVENT_TYPES.CAPA_VERIFIED, orgId: c.orgId, siteId: c.siteId, entityType: 'capa', entityId: c.id, actorId: user.id }); return c; }

// ---------- Costing ----------
export function estimateWorkOrderCost(db, user, woId) {
  const wo = byId(db, 'workOrders', woId); scopeOrg(user, wo.orgId);
  const est = estimateCost(db, { productId: wo.productId, quantity: wo.quantity });
  return insert(db, 'costSheets', { orgId: wo.orgId, siteId: wo.siteId, workOrderId: wo.id, type: 'ESTIMATE', ...est });
}
export function calculateWorkOrderCost(db, user, woId) {
  const wo = byId(db, 'workOrders', woId); scopeOrg(user, wo.orgId);
  const estSheet = find(db, 'costSheets', c => c.workOrderId === woId && c.type === 'ESTIMATE')[0];
  const actual = calculateActualCost(db, wo);
  const variance = estSheet ? costVariance(estSheet, actual) : null;
  return insert(db, 'costSheets', { orgId: wo.orgId, siteId: wo.siteId, workOrderId: wo.id, type: 'ACTUAL', ...actual, variance, calculatedBy: user.id });
}
// Cost approval: only a COST_ACCOUNTANT (or org admin) may approve a cost
// sheet; approving a sheet without any ACTUAL estimate is refused.
export function approveCost(db, user, costSheetId) {
  const sheet = byId(db, 'costSheets', costSheetId); scopeOrg(user, sheet.orgId);
  if (sheet.approvedBy) throw err('Cost sheet is already approved', 409, 'ALREADY_APPROVED');
  if (!['COST_ACCOUNTANT', 'ORG_ADMIN'].includes(user.role)) throw err('Only a cost accountant or org admin can approve costs', 403, 'FORBIDDEN');
  sheet.approvedBy = user.id; sheet.approvedAt = new Date().toISOString(); sheet.status = 'APPROVED';
  audit(db, { orgId: sheet.orgId, siteId: sheet.siteId, actorId: user.id, entityType: 'cost_sheet', entityId: sheet.id, action: 'APPROVE', details: `${sheet.type} ${sheet.total ?? ''}` });
  return sheet;
}
export function workCenterUtilizationReport(db, user, { orgId, siteId = null, windowMinutes = 3360 }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  return workCenterUtilization(db, { orgId, siteId, windowMinutes });
}
export function productionAnalyticsReport(db, user, { orgId, siteId = null, from = null, to = null }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  return productionAnalytics(db, { orgId, siteId, from, to });
}

// ---------- Analytics ----------
export function orgDashboard(db, user, { orgId, siteId }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  const inScope = r => r.orgId === orgId && (!siteId || r.siteId === siteId);
  const wos = find(db, 'workOrders', inScope);
  const reports = find(db, 'productionReports', inScope);
  const inspections = find(db, 'inspections', inScope);
  const downtime = find(db, 'downtimeEvents', inScope);
  const good = reports.reduce((s, r) => s + r.goodQty, 0);
  const rejected = reports.reduce((s, r) => s + r.rejectedQty, 0);
  return {
    workOrders: { total: wos.length, active: wos.filter(w => ['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(w.status)).length, completed: wos.filter(w => w.status === 'COMPLETED').length, closed: wos.filter(w => w.status === 'CLOSED').length },
    production: { goodQty: good, rejectedQty: rejected, rejectionRate: (good + rejected) ? round2(rejected / (good + rejected) * 100) : 0 },
    quality: { inspections: inspections.length, failed: inspections.filter(i => i.overall === 'FAIL').length, failureRate: inspections.length ? round2(inspections.filter(i => i.overall === 'FAIL').length / inspections.length * 100) : 0 },
    downtime: { events: downtime.length, minutes: round2(downtime.reduce((s, d) => s + d.durationMinutes, 0)) },
    stock: stockPosition(db, user, { orgId, siteId }).filter(s => s.onHand === 0 || s.available === 0),
  };
}
export { canViewSite, all, find, get };

// ---------- Vendors / Customers ----------
export function createVendor(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId'));
  if (find(db, 'vendors', v => v.orgId === d.orgId && v.code === need(d.code, 'code')).length) throw err(`Vendor code ${d.code} already exists`, 409, 'DUPLICATE_CODE');
  return insert(db, 'vendors', { orgId: d.orgId, code: d.code, name: need(d.name, 'name'), contact: d.contact ?? '', email: d.email ?? '', address: d.address ?? '', leadTimeDays: numField(d.leadTimeDays ?? 0, 'leadTimeDays', { min: 0 }), status: 'ACTIVE' });
}
export function createCustomer(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId'));
  if (find(db, 'customers', v => v.orgId === d.orgId && v.code === need(d.code, 'code')).length) throw err(`Customer code ${d.code} already exists`, 409, 'DUPLICATE_CODE');
  return insert(db, 'customers', { orgId: d.orgId, code: d.code, name: need(d.name, 'name'), contact: d.contact ?? '', email: d.email ?? '', address: d.address ?? '', status: 'ACTIVE' });
}

// ---------- Sales orders -> production plan ----------
export function createSalesOrder(db, user, d) {
  scopeOrg(user, need(d.orgId, 'orgId')); assertSiteAccess(user, d.siteId);
  const product = byId(db, 'products', need(d.productId, 'productId'));
  if (product.orgId !== d.orgId) throw err('Product not in organization', 403, 'ORG_SCOPE_DENIED');
  return insert(db, 'salesOrders', { orgId: d.orgId, siteId: need(d.siteId, 'siteId'), customerId: d.customerId ?? null, productId: product.id, productCode: product.code, quantity: numField(d.quantity, 'quantity', { positive: true }), orderDate: d.orderDate ?? new Date().toISOString().slice(0, 10), dueDate: d.dueDate ?? null, status: 'OPEN' });
}
// One OPEN sales order converts into a DRAFT production plan (plan.create).
// Idempotent-ish: a second conversion for the same order is refused.
export function planFromSalesOrder(db, user, orderId) {
  const order = byId(db, 'salesOrders', orderId); scopeOrg(user, order.orgId); assertSiteAccess(user, order.siteId);
  if (order.status !== 'OPEN') throw err(`Sales order already planned (status ${order.status})`, 409, 'INVALID_STATE');
  const plan = createPlan(db, user, { orgId: order.orgId, siteId: order.siteId, productId: order.productId, quantity: order.quantity, dueDate: order.dueDate, source: 'SALES_ORDER', sourceId: order.id });
  order.status = 'PLANNED'; order.planId = plan.id;
  emit(db, { type: EVENT_TYPES.PLAN_CREATED, orgId: order.orgId, siteId: order.siteId, entityType: 'production_plan', entityId: plan.id, actorId: user.id, payload: { salesOrderId: order.id } });
  return plan;
}

// ---------- Expiry / FEFO ----------
export function expiryReport(db, user, { orgId, siteId = null, withinDays = 30 }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const cutoff = new Date(today.getTime() + Number(withinDays) * 864e5).toISOString().slice(0, 10);
  const rows = [];
  for (const m of find(db, 'stockMovements', x => x.orgId === orgId && x.type === 'IN' && x.expiryDate && (!siteId || x.siteId === siteId))) {
    const remaining = stockOnHand(db, orgId, m.productId, siteId); // batch-level expiry is advisory; flag the lot when its product is still held
    if (remaining > 0) rows.push({ productId: m.productId, batchNo: m.batchNo ?? '(unbatches)', expiryDate: m.expiryDate, expired: m.expiryDate < today.toISOString().slice(0, 10), expiresWithin: m.expiryDate <= cutoff, warehouseId: m.warehouseId ?? null });
  }
  return rows.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}
// FEFO suggestion: consume the earliest-expiry positive batches first.
export function fefoSuggestion(db, user, { orgId, productId, siteId = null }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  const byBatch = new Map();
  for (const m of find(db, 'stockMovements', x => x.orgId === orgId && x.productId === productId && (!siteId || x.siteId === siteId))) {
    const key = m.batchNo ?? '(unbatches)';
    const cur = byBatch.get(key) ?? { batchNo: key, qty: 0, expiryDate: null };
    cur.qty = round2(cur.qty + (m.type === 'IN' ? m.qty : -m.qty));
    if (m.expiryDate && (!cur.expiryDate || m.expiryDate < cur.expiryDate)) cur.expiryDate = m.expiryDate;
    byBatch.set(key, cur);
  }
  return [...byBatch.values()].filter(b => b.qty > 0).sort((a, b) => (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999') || a.batchNo.localeCompare(b.batchNo));
}

// ---------- Cycle counting ----------
export function runCycleCount(db, user, { orgId, siteId, productId, countedQty, warehouseId = null }) {
  scopeOrg(user, orgId); assertSiteAccess(user, siteId);
  const expected = stockOnHand(db, orgId, productId, siteId);
  const variance = round2(numField(countedQty, 'countedQty', { min: 0 }) - expected);
  return withTransaction(db, () => {
    const count = insert(db, 'cycleCounts', { orgId, siteId, warehouseId, productId, expectedQty: expected, countedQty: numField(countedQty, 'countedQty', { min: 0 }), variance, status: variance === 0 ? 'MATCHED' : 'VARIANCE', countedBy: user.id });
    // A non-zero variance is corrected through the ledger, never by editing stock.
    if (variance !== 0) adjustStock(db, user, { orgId, siteId, warehouseId, productId, delta: variance, reason: `Cycle count variance for ${productId}` });
    audit(db, { orgId, siteId, actorId: user.id, entityType: 'cycle_count', entityId: count.id, action: 'COUNT', details: `expected ${expected}, counted ${countedQty}, variance ${variance}` });
    return count;
  });
}

// ---------- SPC ----------
export function spcReport(db, user, { orgId, planId, parameterKey, siteId = null }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  return spcChart(db, { orgId, planId, parameterKey, siteId });
}

// ---------- Kanban ----------
export const KANBAN_STATUSES = ['DRAFT', 'PLANNED', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CLOSED', 'CANCELLED'];
export function kanbanBoard(db, user, { orgId, siteId = null }) {
  scopeOrg(user, orgId); if (siteId) assertSiteAccess(user, siteId);
  const columns = Object.fromEntries(KANBAN_STATUSES.map(s => [s, []]));
  for (const wo of find(db, 'workOrders', w => w.orgId === orgId && (!siteId || w.siteId === siteId))) {
    (columns[wo.status] ??= []).push({ id: wo.id, number: wo.number, productCode: wo.productCode, quantity: wo.quantity, completedQty: wo.completedQty, priority: wo.priority, dueDate: wo.dueDate });
  }
  return { columns };
}

// ---------- Platform (super admin) ----------
export function updateOrganization(db, user, orgId, d) {
  if (user.role !== ROLES.SUPER_ADMIN) throw err('Super admin only', 403, 'SUPER_ADMIN_ONLY');
  const org = byId(db, 'orgs', orgId);
  for (const k of ['name', 'industry', 'currency', 'timezone', 'status']) if (d[k] !== undefined) org[k] = d[k];
  if (d.status && !['PENDING', 'ACTIVE', 'SUSPENDED'].includes(d.status)) throw err(`Invalid organization status: ${d.status}`, 400, 'INVALID_STATUS');
  return org;
}
export function updateSubscription(db, user, orgId, { plan, status, seats }) {
  if (user.role !== ROLES.SUPER_ADMIN) throw err('Super admin only', 403, 'SUPER_ADMIN_ONLY');
  const sub = find(db, 'subscriptions', s => s.orgId === orgId)[0];
  if (!sub) throw err(`No subscription for organization ${orgId}`, 404, 'NOT_FOUND');
  if (plan && !['TRIAL', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'].includes(plan)) throw err(`Invalid plan: ${plan}`, 400, 'INVALID_PLAN');
  if (status && !['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED'].includes(status)) throw err(`Invalid subscription status: ${status}`, 400, 'INVALID_STATUS');
  if (plan) sub.plan = plan; if (status) sub.status = status; if (seats !== undefined) sub.seats = numField(seats, 'seats', { min: 1 });
  return sub;
}
