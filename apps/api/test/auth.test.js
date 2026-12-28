import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login, canViewSite, assertSiteAccess } from '../src/auth.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('seed: org, 2 sites, 12 machines, 25 products', () => {
  const db = freshDb();
  assert.equal([...db.orgs.values()].length, 1);
  assert.equal([...db.sites.values()].length, 2);
  assert.equal([...db.machines.values()].length, 12);
  assert.equal([...db.products.values()].length, 25);
});

test('login rejects bad password; token auth works', () => {
  const db = freshDb();
  assert.throws(() => login(db, 'admin@alpha.local', 'wrong'), /Invalid/);
  const { token, user: u } = login(db, 'admin@alpha.local', 'Alpha@123');
  assert.ok(token); assert.equal(u.role, 'ORG_ADMIN');
});

test('site isolation: Nashik user cannot view Pune records', () => {
  const db = freshDb(); const nashik = user(db, 'nashik@alpha.local', 'Nashik@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  assert.equal(canViewSite(nashik, pune.id), false);
  assert.throws(() => assertSiteAccess(nashik, pune.id), /Site access denied/);
});

test('site scope enforcement: Pune-scoped user blocked from Nashik site', () => {
  const db = freshDb(); const planner = user(db, 'planner@alpha.local', 'Planner@123');
  const nashik = [...db.sites.values()].find(s => s.code === 'NASHIK');
  const fg = [...db.products.values()].find(p => p.code === 'FG-1001');
  assert.throws(() => svc.createPlan(db, planner, { orgId: 'org_alpha', siteId: nashik.id, productId: fg.id, quantity: 10, dueDate: '2026-12-31' }), /Site access denied/);
});
