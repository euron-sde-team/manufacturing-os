import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('cost approval: only accountants/admins approve, double-approval refused', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  const wo = svc.createWorkOrder(db, admin, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, quantity: 10 });
  const est = svc.estimateWorkOrderCost(db, admin, wo.id);
  const planner = user(db, 'planner@alpha.local', 'Planner@123');
  assert.throws(() => svc.approveCost(db, planner, est.id), /cost accountant/);
  assert.equal(svc.approveCost(db, admin, est.id).status, 'APPROVED');
  assert.throws(() => svc.approveCost(db, admin, est.id), /already approved/);
});

test('costing: estimate for FG-1001 x100 has material > 0; actual + variance after issue/report', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  const wo = svc.createWorkOrder(db, admin, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, quantity: 100 });
  const est = svc.estimateWorkOrderCost(db, admin, wo.id);
  assert.ok(est.material > 0 && est.total > 0 && est.unitCost > 0);
  svc.transitionWorkOrder(db, admin, wo.id, 'PLANNED');
  svc.transitionWorkOrder(db, admin, wo.id, 'RELEASED');
  svc.startOperation(db, admin, wo.id, 1);
  svc.reportProduction(db, admin, wo.id, { seq: 1, goodQty: 100, laborHours: 10, machineHours: 10 });
  const actual = svc.calculateWorkOrderCost(db, admin, wo.id);
  assert.ok(actual.total > 0); assert.ok(actual.variance !== null);
});
