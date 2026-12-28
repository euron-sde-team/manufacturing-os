import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('master admin: department, warehouse, work centre, machine; duplicate codes refused', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  assert.equal(svc.createDepartment(db, admin, { orgId: 'org_alpha', siteId: pune.id, name: 'Assembly' }).name, 'Assembly');
  const wh = svc.createWarehouse(db, admin, { orgId: 'org_alpha', siteId: pune.id, code: 'WH-NEW', name: 'New Warehouse' });
  assert.equal(wh.code, 'WH-NEW');
  assert.throws(() => svc.createWarehouse(db, admin, { orgId: 'org_alpha', siteId: pune.id, code: 'WH-NEW', name: 'Dup' }), /already exists/);
  const wc = svc.createWorkCenter(db, admin, { orgId: 'org_alpha', siteId: pune.id, code: 'WC-NEW', name: 'New Centre' });
  assert.equal(wc.code, 'WC-NEW');
  const m = svc.createMachine(db, admin, { orgId: 'org_alpha', siteId: pune.id, code: 'M-NEW', name: 'New Machine', workCenterId: wc.id });
  assert.equal(m.status, 'IDLE');
  assert.throws(() => svc.createMachine(db, admin, { orgId: 'org_alpha', siteId: pune.id, code: 'M-NEW', name: 'Dup' }), /already exists/);
});

test('master admin: cross-site creation refused for site-scoped users', () => {
  const db = freshDb(); const nashik = user(db, 'nashik@alpha.local', 'Nashik@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  assert.throws(() => svc.createDepartment(db, nashik, { orgId: 'org_alpha', siteId: pune.id, name: 'Nope' }), /Site access denied/);
});
