import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import { computeOee } from '../src/domain.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('OEE: A=90%, P=100%, Q=95% -> 85.5%', () => {
  const oee = computeOee({ plannedMinutes: 480, runtimeMinutes: 480, downtimeMinutes: 48, idealCycleMinutes: 5, goodQty: 95, totalQty: 100 });
  assert.equal(oee.availability, 90); assert.equal(oee.performance, 100); assert.equal(oee.quality, 95); assert.equal(oee.oee, 85.5);
});

test('downtime rejects invalid categories; machine status transitions are validated', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const machine = [...db.machines.values()].find(m => m.siteId === pune.id);
  assert.throws(() => svc.recordDowntime(db, admin, { orgId: 'org_alpha', siteId: pune.id, machineId: machine.id, category: 'LUNCH', durationMinutes: 30 }), /Invalid downtime category/);
  assert.equal(svc.setMachineStatus(db, admin, machine.id, { status: 'MAINTENANCE', reason: 'Preventive' }).status, 'MAINTENANCE');
  assert.throws(() => svc.setMachineStatus(db, admin, machine.id, { status: 'BROKEN' }), /Invalid machine status/);
});

test('shop floor: downtime recorded and machine status changes', () => {
  const db = freshDb(); const admin = user(db, 'admin@alpha.local', 'Alpha@123');
  const pune = [...db.sites.values()].find(s => s.code === 'PUNE');
  const machine = [...db.machines.values()].find(m => m.siteId === pune.id);
  const ev = svc.recordDowntime(db, admin, { orgId: 'org_alpha', siteId: pune.id, machineId: machine.id, category: 'BREAKDOWN', durationMinutes: 30, reason: 'Belt slip' });
  assert.equal(ev.durationMinutes, 30);
  assert.ok([...db.downtimeEvents.values()].some(d => d.id === ev.id));
});
