import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import { assertWoTransition, WO_TRANSITIONS } from '../src/domain.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('work order state machine: all defined transitions, invalid rejected', () => {
  for (const [from, tos] of Object.entries(WO_TRANSITIONS)) {
    for (const to of Object.keys(WO_TRANSITIONS)) {
      if (tos.includes(to)) assert.doesNotThrow(() => assertWoTransition(from, to));
      else assert.throws(() => assertWoTransition(from, to), /cannot move/);
    }
  }
});

test('full work-order lifecycle with release gate and material issue', () => {
  const db = freshDb();
  const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  const wo = svc.createWorkOrder(db, admin, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, quantity: 100 });
  assert.equal(wo.status, 'DRAFT');
  svc.transitionWorkOrder(db, admin, wo.id, 'PLANNED');
  svc.transitionWorkOrder(db, admin, wo.id, 'RELEASED');
  svc.startOperation(db, admin, wo.id, 1);
  svc.reportProduction(db, admin, wo.id, { seq: 1, goodQty: 90, rejectedQty: 5, reworkQty: 0, scrapQty: 5, laborHours: 4, machineHours: 4 });
  assert.equal(db.workOrders.get(wo.id).completedQty, 100);
  assert.throws(() => svc.reportProduction(db, admin, wo.id, { seq: 1, goodQty: 1 }), /exceeds remaining/);
  svc.transitionWorkOrder(db, admin, wo.id, 'COMPLETED');
  svc.transitionWorkOrder(db, admin, wo.id, 'CLOSED');
  assert.equal(db.workOrders.get(wo.id).status, 'CLOSED');
});

test('operation dependency: cannot start op 2 before op 1 completes', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  const wo = svc.createWorkOrder(db, admin, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, quantity: 10 });
  svc.transitionWorkOrder(db, admin, wo.id, 'PLANNED');
  svc.transitionWorkOrder(db, admin, wo.id, 'RELEASED');
  assert.throws(() => svc.startOperation(db, admin, wo.id, 2), /must complete/);
});

test('release gate: insufficient material blocks release without override', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  const wo = svc.createWorkOrder(db, admin, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, quantity: 10000 });
  svc.transitionWorkOrder(db, admin, wo.id, 'PLANNED');
  assert.throws(() => svc.transitionWorkOrder(db, admin, wo.id, 'RELEASED'), /shortages/);
  assert.equal(svc.transitionWorkOrder(db, admin, wo.id, 'RELEASED', { override: true }).status, 'RELEASED');
});
