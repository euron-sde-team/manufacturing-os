import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';

let server; const base = 'http://localhost:4072';
const dbFile = path.join(os.tmpdir(), 'mes-http-test-' + Date.now() + '.json');
async function req(method, p, token, body) {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
async function login(email, password) {
  const r = await req('POST', '/api/auth/login', null, { email, password });
  assert.equal(r.status, 200, r.json.error);
  return r.json.token;
}

before(async () => { server = createServer(dbFile, { seedIfEmpty: true }).listen(4072); await new Promise(r => server.on('listening', r)); });
after(() => { server?.close(); try { fs.unlinkSync(dbFile); } catch {} });

test('HTTP: demo seed is opt-in (SEED_ON_START=true only, off by default)', async () => {
  const saved = process.env.SEED_ON_START;
  delete process.env.SEED_ON_START; // default must not seed
  const emptyFile = path.join(os.tmpdir(), 'mes-noseed-' + Date.now() + '.json');
  const empty = createServer(emptyFile).listen(0);
  await new Promise(r => empty.on('listening', r));
  try {
    const r = await fetch(`http://localhost:${empty.address().port}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@alpha.local', password: 'Alpha@123' }),
    });
    assert.equal(r.status, 401, 'unseeded store rejects demo logins');
  } finally {
    empty.close();
    if (saved !== undefined) process.env.SEED_ON_START = saved;
    try { fs.unlinkSync(emptyFile); } catch {}
  }
});

test('HTTP: super admin is platform-only — overview works, production lists are empty', async () => {
  const sup = await login('superadmin@manufacturingos.local', 'SuperAdmin@123');
  const ov = await req('GET', '/api/platform/overview', sup);
  assert.equal(ov.status, 200);
  assert.equal(ov.json.counts.organizations, 1);
  assert.equal(ov.json.organizations[0].plan, 'PROFESSIONAL');
  assert.ok(Array.isArray(ov.json.users) && ov.json.users.length >= 8);
  const wos = await req('GET', '/api/work-orders', sup);
  assert.equal(wos.status, 200);
  assert.deepEqual(wos.json, [], 'super admin must not see production work orders');
  const prod = await req('GET', '/api/products', sup);
  assert.deepEqual(prod.json, []);
});

test('HTTP: org admin is refused platform overview and sees only own-org work orders', async () => {
  const admin = await login('admin@alpha.local', 'Alpha@123');
  const ov = await req('GET', '/api/platform/overview', admin);
  assert.equal(ov.status, 403);
  const wos = await req('GET', '/api/work-orders', admin);
  assert.equal(wos.status, 200);
  assert.equal(wos.json.length, 1);
  assert.equal(wos.json[0].orgId, 'org_alpha');
  const bad = await req('POST', '/api/auth/login', null, { email: 'admin@alpha.local', password: 'Wrong@123' });
  assert.equal(bad.status, 401);
});

test('HTTP: /health is unauthenticated and reports ok', async () => {
  const r = await req('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.json.status, 'ok');
});

test('HTTP: repeated failed logins are rate limited (429)', async () => {
  // One earlier failed login in this file already counts toward the limit;
  // the 5th consecutive failure in this loop must already be a 429.
  for (let i = 0; i < 6; i++) {
    const r = await req('POST', '/api/auth/login', null, { email: 'admin@alpha.local', password: 'Wrong@123' });
    if (i < 4) assert.equal(r.status, 401, `attempt ${i + 1} should still be a normal 401`);
    else assert.equal(r.status, 429, `attempt ${i + 1} must be rate limited`);
  }
});
