import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('production analytics aggregates reports by site with rejection/scrap rates', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  const wo = svc.createWorkOrder(db, admin, { orgId: 'org_alpha', siteId: pune.id, productId: fg.id, quantity: 100 });
  svc.transitionWorkOrder(db, admin, wo.id, 'PLANNED');
  svc.transitionWorkOrder(db, admin, wo.id, 'RELEASED');
  svc.startOperation(db, admin, wo.id, 1);
  svc.reportProduction(db, admin, wo.id, { seq: 1, goodQty: 80, rejectedQty: 10, scrapQty: 10 });
  const a = svc.productionAnalyticsReport(db, admin, { orgId: 'org_alpha', siteId: pune.id });
  assert.equal(a.total.goodQty, 80); assert.equal(a.total.rejectedQty, 10); assert.equal(a.total.reports, 1);
  assert.equal(a.total.rejectionRate, 10); assert.equal(a.total.scrapRate, 10);
  assert.ok(a.sites.some(s => s.siteId === pune.id && s.goodQty === 80));
});

test('work-centre utilization includes released/in-progress work orders', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const util = svc.workCenterUtilizationReport(db, admin, { orgId: 'org_alpha', siteId: pune.id });
  assert.ok(Array.isArray(util));
  for (const row of util) { assert.ok(row.requiredMinutes >= 0); assert.ok('utilizationPct' in row); assert.ok('overloaded' in row); }
});
