import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import { stockOnHand } from '../src/domain.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }
function pune(db) { return [...db.sites.values()].find(s => s.code === 'PUNE'); }
function product(db, code) { return [...db.products.values()].find(p => p.code === code); }
function warehouse(db, code) { return [...db.warehouses.values()].find(w => w.code === code); }

test('vendors and customers: create, duplicate code refused, org scope enforced', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const v = svc.createVendor(db, admin, { orgId: 'org_alpha', code: 'VEN-001', name: 'Acme Steel Ltd' });
  assert.equal(v.code, 'VEN-001');
  assert.throws(() => svc.createVendor(db, admin, { orgId: 'org_alpha', code: 'VEN-001', name: 'Dupe' }), /already exists/);
  const c = svc.createCustomer(db, admin, { orgId: 'org_alpha', code: 'CUS-001', name: 'Beta Corp' });
  assert.equal(c.status, 'ACTIVE');
  // Cross-org write is refused.
  assert.throws(() => svc.createVendor(db, admin, { orgId: 'org_other', code: 'VEN-002', name: 'Intruder' }), /Organization access denied/);
});

test('sales order converts to a production plan once; second conversion refused', () => {
  const db = freshDb(); const planner = user(db, 'planner@alpha.local', 'Planner@123'); const site = pune(db);
  const fg = product(db, 'FG-1001');
  const order = svc.createSalesOrder(db, planner, { orgId: 'org_alpha', siteId: site.id, productId: fg.id, quantity: 25, dueDate: '2027-01-15' });
  assert.equal(order.status, 'OPEN');
  const plan = svc.planFromSalesOrder(db, planner, order.id);
  assert.equal(plan.productId, fg.id);
  assert.equal([...db.salesOrders.values()].find(o => o.id === order.id).status, 'PLANNED');
  assert.throws(() => svc.planFromSalesOrder(db, planner, order.id), /already planned/);
});

test('expiry report + FEFO order earliest-expiry batches first', () => {
  const db = freshDb(); const store = user(db, 'store@alpha.local', 'Store@123'); const site = pune(db);
  const steel = product(db, 'RM-STEEL'); const wh = warehouse(db, 'WH-RM');
  svc.receiveStock(db, store, { orgId: 'org_alpha', siteId: site.id, warehouseId: wh.id, productId: steel.id, qty: 10, batchNo: 'B-LATE', expiryDate: '2027-06-01' });
  svc.receiveStock(db, store, { orgId: 'org_alpha', siteId: site.id, warehouseId: wh.id, productId: steel.id, qty: 10, batchNo: 'B-SOON', expiryDate: '2026-12-20' });
  const fefo = svc.fefoSuggestion(db, store, { orgId: 'org_alpha', productId: steel.id, siteId: site.id });
  assert.equal(fefo[0].batchNo, 'B-SOON', 'earliest expiry first');
  const expiry = svc.expiryReport(db, store, { orgId: 'org_alpha', siteId: site.id, withinDays: 90 });
  assert.ok(expiry.some(e => e.batchNo === 'B-SOON'), 'expiry report lists dated batches');
});

test('cycle count with variance corrects stock through the ledger', () => {
  const db = freshDb(); const store = user(db, 'store@alpha.local', 'Store@123'); const site = pune(db);
  const steel = product(db, 'RM-STEEL');
  const before = stockOnHand(db, 'org_alpha', steel.id, site.id);
  const count = svc.runCycleCount(db, store, { orgId: 'org_alpha', siteId: site.id, productId: steel.id, countedQty: before - 5 });
  assert.equal(count.status, 'VARIANCE');
  assert.equal(count.variance, -5);
  assert.equal(stockOnHand(db, 'org_alpha', steel.id, site.id), before - 5, 'ledger corrected, not edited');
  const match = svc.runCycleCount(db, store, { orgId: 'org_alpha', siteId: site.id, productId: steel.id, countedQty: before - 5 });
  assert.equal(match.status, 'MATCHED');
});

test('SPC chart computes mean, 3-sigma limits and flags out-of-control points', () => {
  const db = freshDb(); const quality = user(db, 'quality@alpha.local', 'Quality@123'); const site = pune(db);
  const plan = [...db.inspectionPlans.values()][0];
  const values = [100.0, 100.1, 99.9, 100.2, 99.8, 100.0, 100.1, 99.9, 100.0, 100.0];
  for (const v of values) svc.performInspection(db, quality, { planId: plan.id, siteId: site.id, results: [{ key: 'length', value: v }] });
  const chart = svc.spcReport(db, quality, { orgId: 'org_alpha', planId: plan.id, parameterKey: 'length' });
  assert.equal(chart.samples, 10 + 1, 'includes the seeded inspection');
  assert.ok(Math.abs(chart.mean - 100) < 0.2, `mean ~100, got ${chart.mean}`);
  assert.ok(chart.ucl > chart.mean && chart.lcl < chart.mean);
  assert.equal(chart.points.every(p => typeof p.outOfControl === 'boolean'), true);
  // A wild outlier must be flagged out of control.
  svc.performInspection(db, quality, { planId: plan.id, siteId: site.id, results: [{ key: 'length', value: 120 }] });
  const after = svc.spcReport(db, quality, { orgId: 'org_alpha', planId: plan.id, parameterKey: 'length' });
  assert.ok(after.points.some(p => p.value === 120 && p.outOfControl === true), 'outlier flagged out of control');
});

test('kanban board groups work orders by status', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123'); const site = pune(db);
  const board = svc.kanbanBoard(db, admin, { orgId: 'org_alpha', siteId: site.id });
  assert.ok(Array.isArray(board.columns.RELEASED));
  assert.equal(board.columns.RELEASED[0].number, 'WO-5001');
  assert.deepEqual(Object.keys(board.columns).sort(), ['CANCELLED', 'CLOSED', 'COMPLETED', 'DRAFT', 'IN_PROGRESS', 'ON_HOLD', 'PLANNED', 'RELEASED']);
});

test('super admin updates organization and subscription; org admin refused', () => {
  const db = freshDb(); const superAdmin = user(db, 'superadmin@manufacturingos.local', 'SuperAdmin@123');
  const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const org = svc.updateOrganization(db, superAdmin, 'org_alpha', { status: 'SUSPENDED', name: 'Alpha Industrial' });
  assert.equal(org.status, 'SUSPENDED');
  assert.throws(() => svc.updateOrganization(db, superAdmin, 'org_alpha', { status: 'BOGUS' }), /Invalid organization status/);
  const sub = svc.updateSubscription(db, superAdmin, 'org_alpha', { plan: 'PROFESSIONAL', status: 'ACTIVE', seats: 25 });
  assert.equal(sub.plan, 'PROFESSIONAL'); assert.equal(sub.seats, 25);
  assert.throws(() => svc.updateSubscription(db, superAdmin, 'org_alpha', { plan: 'GOLD' }), /Invalid plan/);
  assert.throws(() => svc.updateOrganization(db, admin, 'org_alpha', { status: 'ACTIVE' }), /Super admin only/);
  assert.throws(() => svc.updateSubscription(db, admin, 'org_alpha', { plan: 'STARTER' }), /Super admin only/);
});
