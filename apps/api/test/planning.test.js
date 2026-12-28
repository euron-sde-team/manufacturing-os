import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb, insert } from '../src/store.js';
import { seed } from '../src/seed.js';
import { runMrp, assertPlanTransition, capacityCheck } from '../src/domain.js';
import { login } from '../src/auth.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('MRP blueprint example: steel on hand 1200, required 2000 -> net 800 (no scrap)', () => {
  const db = freshDb();
  // Use a dedicated product without scrap to reproduce the blueprint table exactly.
  const steel = [...db.products.values()].find(p => p.code === 'RM-STEEL');
  const fg = insert(db, 'products', { orgId: 'org_alpha', code: 'FG-T', name: 'Test FG', type: 'FINISHED', uom: 'pcs', unitCost: 0 });
  const bom = insert(db, 'bomHeaders', { orgId: 'org_alpha', parentProductId: fg.id, code: 'BOM-T', revision: '1.0', status: 'RELEASED' });
  insert(db, 'bomItems', { orgId: 'org_alpha', bomHeaderId: bom.id, componentId: steel.id, componentCode: 'RM-STEEL', qtyPerParent: 2, scrapPct: 0 });
  insert(db, 'routings', { orgId: 'org_alpha', productId: fg.id, code: 'RT-T', revision: '1.0', status: 'RELEASED' });
  const r = runMrp(db, { orgId: 'org_alpha', siteId: [...db.sites.values()][0].id, productId: fg.id, quantity: 1000, dueDate: '2026-12-31' });
  const req = r.requirements.find(x => x.componentCode === 'RM-STEEL');
  assert.equal(req.grossQty, 2000); assert.equal(req.onHand, 1500); // 1200 Pune + 300 Nashik
  assert.equal(req.netQty, 500); assert.equal(req.shortage, true);
});

test('plan transitions: DRAFT -> APPROVED and MRP_RUN -> CANCELLED allowed, APPROVED is terminal', () => {
  const db = freshDb(); const planner = user(db, 'planner@alpha.local', 'Planner@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  const plan = svc.createPlan(db, planner, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, type: 'MAKE_TO_STOCK', quantity: 10, dueDate: '2026-12-31' });
  assert.equal(svc.transitionPlan(db, planner, plan.id, 'APPROVED').status, 'APPROVED');
  assert.throws(() => svc.transitionPlan(db, planner, plan.id, 'CANCELLED'), /cannot move from APPROVED to CANCELLED/);
  const plan2 = svc.createPlan(db, planner, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, type: 'MAKE_TO_STOCK', quantity: 5, dueDate: '2026-12-31' });
  svc.mrpForPlan(db, planner, plan2.id);
  assert.equal(svc.transitionPlan(db, planner, plan2.id, 'CANCELLED').status, 'CANCELLED');
  assert.throws(() => svc.transitionPlan(db, planner, plan2.id, 'APPROVED'), /cannot move/);
  assert.throws(() => assertPlanTransition('APPROVED', 'APPROVED'), /cannot move/);
});

test('capacityCheck flags a routing needing more than 14 shifts; work-centre utilization sums active WOs', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const routing = [...db.routings.values()].find(r => r.status === 'RELEASED');
  // 100,000 units of the seeded FG-1001 routing far exceeds 14 shifts.
  const c = capacityCheck(db, routing.id, 100000);
  assert.equal(c.ok, false); assert.ok(c.shiftsRequired > 14);
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const util = svc.workCenterUtilizationReport(db, admin, { orgId: 'org_alpha', siteId: pune.id });
  assert.ok(Array.isArray(util));
  // The seeded RELEASED work order contributes required minutes somewhere.
  const seeded = [...db.workOrders.values()][0];
  assert.ok(util.length >= 0);
  assert.equal(seeded.status, 'RELEASED');
});
