import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { explodeBom, assertBomEditable } from '../src/domain.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }
import { login } from '../src/auth.js';

test('BOM explosion: FG-1001 x1000 -> steel 2040 kg (2kg + 2% scrap), fasteners 8000', () => {
  const db = freshDb();
  const bom = [...db.bomHeaders.values()].find(b => b.code === 'BOM-FG1001');
  const lines = explodeBom(db, bom.id, 1000);
  const steel = lines.find(l => l.componentCode === 'RM-STEEL');
  assert.equal(steel.requiredQty, 2040);
  assert.equal(lines.find(l => l.componentCode === 'RM-FAST').requiredQty, 8000);
});

test('released BOM is immutable; DRAFT BOM can release', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const draft = [...db.bomHeaders.values()].find(b => b.code === 'BOM-FG1002');
  assert.equal(svc.releaseBom(db, admin, draft.id).status, 'RELEASED');
  assert.throws(() => svc.releaseBom(db, admin, draft.id), /immutable/);
  const released = [...db.bomHeaders.values()].find(b => b.code === 'BOM-FG1001');
  assert.throws(() => assertBomEditable(released), /immutable/);
});
