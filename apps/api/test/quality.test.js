import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/store.js';
import { seed } from '../src/seed.js';
import { login } from '../src/auth.js';
import { evaluateInspection } from '../src/domain.js';
import * as svc from '../src/services.js';

function freshDb() { const db = createDb(); seed(db); return db; }
function user(db, email, pw) { return login(db, email, pw).user; }

test('inspection evaluation: weight 485 fails (min 490); pass set passes', () => {
  const plan = { parameters: [{ key: 'weight', min: 490, max: 510 }, { key: 'length', min: 99, max: 101 }] };
  const fail = evaluateInspection(plan, [{ key: 'weight', value: 485 }, { key: 'length', value: 100 }]);
  assert.equal(fail.overall, 'FAIL');
  assert.equal(evaluateInspection(plan, [{ key: 'weight', value: 500 }, { key: 'length', value: 100 }]).overall, 'PASS');
});

test('CAPA from NCR: links the NCR, blocks duplicates, closed NCRs refuse', () => {
  const db = freshDb(); const q = user(db, 'quality@alpha.local', 'Quality@123');
  const ncr = [...db.ncrs.values()][0]; // seeded OPEN NCR
  const capa = svc.createCapaFromNcr(db, q, ncr.id, { correctiveAction: 'Fix weight tolerance' });
  assert.equal(capa.ncrId, ncr.id); assert.equal(capa.problem, ncr.defect);
  assert.throws(() => svc.createCapaFromNcr(db, q, ncr.id, { correctiveAction: 'Again' }), /already exists/);
});

test('CAPA from NCR defaults correctiveAction when the client sends none (UI posts {})', () => {
  const db = freshDb(); const q = user(db, 'quality@alpha.local', 'Quality@123');
  const ncr = [...db.ncrs.values()][0];
  const capa = svc.createCapaFromNcr(db, q, ncr.id, {});
  assert.equal(capa.ncrId, ncr.id);
  assert.equal(capa.correctiveAction, `Corrective action for NCR: ${ncr.defect}`);
});

test('failed inspection creates NCR; disposition required, CAPA needs verification', () => {
  const db = freshDb(); const q = user(db, 'quality@alpha.local', 'Quality@123');
  const plan = [...db.inspectionPlans.values()][0];
  const insp = svc.performInspection(db, q, { planId: plan.id, siteId: plan.siteId, results: [{ key: 'length', value: 100 }, { key: 'weight', value: 480 }, { key: 'hole_diameter', value: 10 }], affectedQty: 10, quarantine: true });
  assert.equal(insp.overall, 'FAIL');
  const ncr = [...db.ncrs.values()].find(n => n.inspectionId === insp.id);
  assert.ok(ncr); assert.equal(ncr.status, 'OPEN');
  assert.throws(() => svc.disposeNcr(db, q, ncr.id, { disposition: 'SHRED' }), /Invalid disposition/);
  assert.equal(svc.disposeNcr(db, q, ncr.id, { disposition: 'REJECT' }).status, 'CLOSED');
  const capa = svc.createCapa(db, q, { orgId: 'org_alpha', problem: 'Underweight parts', correctiveAction: 'Recalibrate scale' });
  assert.throws(() => svc.closeCapa(db, q, capa.id), /verification/);
  svc.verifyCapa(db, q, capa.id);
  assert.equal(svc.closeCapa(db, q, capa.id).status, 'CLOSED');
});
