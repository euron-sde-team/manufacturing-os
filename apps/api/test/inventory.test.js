import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import { stockOnHand, availableQty, postMovement, withTransaction } from '../src/domain.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('inventory: no negative stock, reservation bounded, issue consumes reservation', () => {
  const db = freshDb(); const store = user(db, 'store@alpha.local', 'Store@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const steel = [...db.products.values()].find(p => p.code === 'RM-STEEL');
  const wh = [...db.warehouses.values()].find(w => w.code === 'WH-RM');
  assert.throws(() => postMovement(db, { orgId: 'org_alpha', siteId: pune.id, warehouseId: wh.id, productId: steel.id, type: 'OUT', qty: 99999 }), /Insufficient available/);
  assert.throws(() => svc.reserveStock(db, store, { orgId: 'org_alpha', siteId: pune.id, productId: steel.id, qty: 99999 }), /Cannot reserve/);
  const r = svc.reserveStock(db, store, { orgId: 'org_alpha', siteId: pune.id, productId: steel.id, qty: 100 });
  assert.equal(availableQty(db, 'org_alpha', steel.id, pune.id), stockOnHand(db, 'org_alpha', steel.id, pune.id) - 100);
  svc.issueStock(db, store, { orgId: 'org_alpha', siteId: pune.id, warehouseId: wh.id, productId: steel.id, qty: 100 });
  assert.equal([...db.reservations.values()].find(x => x.id === r.id).status, 'CONSUMED');
  assert.equal(stockOnHand(db, 'org_alpha', steel.id, pune.id), 1100);
});

test('batch tracking and low-stock alerts use ledger aggregates and reorder points', () => {
  const db = freshDb(); const store = user(db, 'store@alpha.local', 'Store@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const steel = [...db.products.values()].find(p => p.code === 'RM-STEEL');
  const wh = [...db.warehouses.values()].find(w => w.code === 'WH-RM');
  svc.receiveStock(db, store, { orgId: 'org_alpha', siteId: pune.id, warehouseId: wh.id, productId: steel.id, qty: 40, batchNo: 'LOT-B1' });
  const batches = svc.batchStockForProduct(db, store, { orgId: 'org_alpha', productId: steel.id, siteId: pune.id });
  const b1 = batches.find(b => b.batchNo === 'LOT-B1');
  assert.equal(b1.qty, 40);
  // Seed RM-STEEL with a reorder point above its Pune available stock.
  steel.reorderPoint = 2000;
  const alerts = svc.lowStockReport(db, store, { orgId: 'org_alpha', siteId: pune.id });
  assert.ok(alerts.some(a => a.code === 'RM-STEEL' && a.reorderPoint === 2000 && a.available <= 2000));
});

test('transaction rollback: failing issue leaves ledger untouched', () => {
  const db = freshDb(); const store = user(db, 'store@alpha.local', 'Store@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const steel = [...db.products.values()].find(p => p.code === 'RM-STEEL');
  const before = [...db.stockMovements.values()].length;
  assert.throws(() => withTransaction(db, () => {
    postMovement(db, { orgId: 'org_alpha', siteId: pune.id, productId: steel.id, type: 'IN', qty: 10 });
    throw new Error('boom');
  }), /boom/);
  assert.equal([...db.stockMovements.values()].length, before);
});
