// HTTP layer: thin router. Authenticate, authorize, call services, persist, respond.
// All manufacturing rules live in domain.js / services.js.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, load, save, defaultDbFile, all, find, get, byId, insert, nextNumber } from './store.js';
import { authenticate, login, requirePermission, publicUser, scopeOrg, canViewSite } from './auth.js';
import { ROLES } from '@manufacturing-mes/shared-types';
import * as svc from './services.js';
import { seed } from './seed.js';
import { audit, computeOee, stockOnHand, capacityCheck } from './domain.js';
import { register as registerWorker } from '../../worker/index.js';

registerWorker(); // in-process domain-event handling (notifications / audit enrichment)

const PORT = Number(process.env.PORT ?? 4000);
const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, '..', '..', 'web', 'public');

// Structured JSON request logging + in-memory login rate limiting
// (5 failed logins per IP per 10 minutes). Reset on restart — fine for this
// single-process slice; move to a shared store when scaling horizontally.
const loginAttempts = new Map(); // ip -> { count, firstAt }
const LOGIN_LIMIT = 5;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
function loginRateLimited(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now - rec.firstAt > LOGIN_WINDOW_MS) { loginAttempts.set(ip, { count: 1, firstAt: now }); return false; }
  rec.count += 1;
  return rec.count > LOGIN_LIMIT;
}
function logRequest(req, startedAt, status) {
  if (process.env.NODE_ENV === 'test') return;
  console.log(JSON.stringify({ ts: new Date().toISOString(), method: req.method, path: req.url, status, ms: Date.now() - startedAt, ip: req.socket?.remoteAddress ?? '' }));
}

// MES_DB_FILE / SEED_ON_START (see .env.example). Env is read at call time so
// tests can pass an explicit dbFile and always seed.
export function resolveDbFile(dbFile) { return dbFile ?? process.env.MES_DB_FILE ?? defaultDbFile; }

export function createServer(dbFile = null, { seedIfEmpty = process.env.SEED_ON_START !== 'false' } = {}) {
  dbFile = resolveDbFile(dbFile);
  let db = load(dbFile);
  if (!db) { db = createDb(); if (seedIfEmpty) seed(db); }
  const persist = () => save(db, dbFile);

  const route = (method, pattern) => {
    const m = pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)');
    return { method, re: new RegExp(`^${m}$`) };
  };
  const routes = [];
  const on = (method, pattern, handler, opts = {}) => routes.push({ ...route(method, pattern), handler, opts });

  const body = async req => {
    let raw = ''; for await (const c of req) raw += c;
    return raw ? JSON.parse(raw) : {};
  };
  // Security headers on every response (including static files).
  const securityHeaders = (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'");
    res.setHeader('Cache-Control', 'no-store');
  };
  const send = (res, status, data) => { securityHeaders(res); res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  const needAuth = (req, res) => { try { return authenticate(db, req); } catch (e) { send(res, e.status ?? 401, { error: e.message }); return null; } };
  const guard = (req, res, perm, user) => { try { requirePermission(user, perm); return true; } catch (e) { send(res, e.status ?? 403, { error: e.message }); return false; } };
  // Super Admin is platform-only: org-scoped records are only visible to
  // users of that org (and their own site). Records without an orgId (e.g.
  // the seeded platform user rows) stay visible to whoever is authenticated.
  const visible = (user, rec) => rec.orgId === undefined || (rec.orgId === user.orgId && (!rec.siteId || canViewSite(user, rec.siteId)));

  // ---- Health / readiness (unauthenticated, for load balancers) ----
  on('GET', '/health', async (req, res) => send(res, 200, { status: 'ok', service: 'manufacturingos-api', uptimeSeconds: Math.round(process.uptime()) }));

  // ---- Auth / platform ----
  on('POST', '/api/auth/login', async (req, res) => {
    const ip = req.socket?.remoteAddress ?? '';
    if (loginRateLimited(ip)) { send(res, 429, { error: 'Too many failed login attempts. Try again later.' }); return; }
    const d = await body(req);
    try { const r = login(db, d.email, d.password); loginAttempts.delete(ip); persist(); send(res, 200, r); }
    catch (e) { audit(db, { orgId: null, actorId: null, entityType: 'auth', entityId: String(d.email ?? ''), action: 'LOGIN_FAILED', details: `ip ${ip}` }); persist(); send(res, e.status ?? 401, { error: e.message }); }
  });
  on('GET', '/api/auth/me', async (req, res) => { const u = needAuth(req, res); if (u) send(res, 200, u); });
  on('POST', '/api/organizations', async (req, res) => {
    const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'org.manage', u)) return;
    const d = await body(req);
    const org = insert(db, 'orgs', { code: d.code, name: d.name, industry: d.industry ?? '', currency: d.currency ?? 'INR', timezone: d.timezone ?? 'UTC', status: 'PENDING' });
    insert(db, 'subscriptions', { orgId: org.id, plan: d.plan ?? 'TRIAL', status: 'TRIAL', seats: d.seats ?? 10 });
    persist(); send(res, 201, org);
  });
  on('GET', '/api/organizations', async (req, res) => {
    const u = needAuth(req, res); if (!u) return;
    send(res, 200, all(db, 'orgs').filter(o => u.role === ROLES.SUPER_ADMIN || o.id === u.orgId));
  });
  on('PATCH', '/api/organizations/:id', async (req, res, p) => {
    const u = needAuth(req, res); if (!u) return; if (u.role !== ROLES.SUPER_ADMIN) { send(res, 403, { error: 'Super admin only' }); return; }
    try { const org = svc.updateOrganization(db, u, p.id, await body(req)); persist(); send(res, 200, org); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); }
  });
  on('GET', '/api/organizations/:id/subscription', async (req, res, p) => {
    const u = needAuth(req, res); if (!u) return; if (u.role !== ROLES.SUPER_ADMIN) { send(res, 403, { error: 'Super admin only' }); return; }
    const sub = all(db, 'subscriptions').find(s => s.orgId === p.id); if (!sub) { send(res, 404, { error: 'No subscription for this organization' }); return; } send(res, 200, sub);
  });
  on('PATCH', '/api/organizations/:id/subscription', async (req, res, p) => {
    const u = needAuth(req, res); if (!u) return; if (u.role !== ROLES.SUPER_ADMIN) { send(res, 403, { error: 'Super admin only' }); return; }
    try { const sub = svc.updateSubscription(db, u, p.id, await body(req)); persist(); send(res, 200, sub); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); }
  });
  on('GET', '/api/sites', async (req, res) => {
    const u = needAuth(req, res); if (!u) return;
    const orgId = new URL(req.url, 'http://x').searchParams.get('orgId');
    send(res, 200, all(db, 'sites').filter(s => visible(u, s) && (!orgId || s.orgId === orgId)));
  });
  on('POST', '/api/sites', async (req, res) => {
    const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'site.manage', u)) return;
    const d = await body(req); scopeOrg(u, d.orgId);
    const site = insert(db, 'sites', { orgId: d.orgId, code: d.code, name: d.name, address: d.address ?? '', status: 'ACTIVE' });
    persist(); send(res, 201, site);
  });
  on('GET', '/api/dashboard', async (req, res) => {
    const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'analytics.view', u)) return;
    const q = new URL(req.url, 'http://x').searchParams;
    try { send(res, 200, svc.orgDashboard(db, u, { orgId: q.get('orgId') ?? u.orgId, siteId: q.get('siteId') })); }
    catch (e) { send(res, e.status ?? 400, { error: e.message }); }
  });
  on('GET', '/api/platform/overview', async (req, res) => {
    const u = needAuth(req, res); if (!u) return; if (u.role !== ROLES.SUPER_ADMIN) { send(res, 403, { error: 'Super admin only' }); return; }
    const orgs = all(db, 'orgs');
    const subs = all(db, 'subscriptions');
    send(res, 200, {
      organizations: orgs.map(o => ({ id: o.id, name: o.name, code: o.code, plan: subs.find(s => s.orgId === o.id)?.plan ?? 'TRIAL', active: o.status === 'ACTIVE' || o.status === 'PENDING' })),
      sites: all(db, 'sites').map(s => ({ id: s.id, name: s.name, orgId: s.orgId, status: s.status })),
      users: all(db, 'users').map(u => ({ id: u.id, name: u.name, email: u.email, role: u.role, orgId: u.orgId ?? null, active: u.active })),
      counts: { organizations: orgs.length, activeSites: all(db, 'sites').filter(s => s.status === 'ACTIVE').length, users: all(db, 'users').length, activeWorkOrders: all(db, 'workOrders').filter(w => ['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(w.status)).length },
      subscriptionCounts: subs.reduce((m, s) => { m[s.plan] = (m[s.plan] ?? 0) + 1; return m; }, {}),
      subscriptions: subs.map(s => ({ orgId: s.orgId, plan: s.plan, status: s.status })),
    });
  });

  // ---- Masters ----
  on('GET', '/api/products', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; send(res, 200, all(db, 'products').filter(p => visible(u, p) && (!q.get('type') || p.type === q.get('type')))); });
  on('POST', '/api/products', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const p = svc.createProduct(db, u, await body(req)); persist(); send(res, 201, p); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/boms', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'bomHeaders').filter(b => visible(u, b))); });
  on('POST', '/api/boms', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const b = svc.createBom(db, u, await body(req)); persist(); send(res, 201, b); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/boms/:id/release', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const b = svc.releaseBom(db, u, p.id); persist(); send(res, 200, b); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/routings', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'routings').filter(r => visible(u, r))); });
  on('POST', '/api/routings', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const r = svc.createRouting(db, u, await body(req)); persist(); send(res, 201, r); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/routings/:id/release', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const r = svc.releaseRouting(db, u, p.id); persist(); send(res, 200, r); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/routings/:id/capacity', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; send(res, 200, capacityCheck(db, p.id, Number(q.get('quantity') ?? 0))); });
  // ---- Master administration ----
  on('GET', '/api/departments', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'departments').filter(r => visible(u, r))); });
  on('POST', '/api/departments', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const d = svc.createDepartment(db, u, await body(req)); persist(); send(res, 201, d); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/warehouses', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'warehouses').filter(r => visible(u, r))); });
  on('POST', '/api/warehouses', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const w = svc.createWarehouse(db, u, await body(req)); persist(); send(res, 201, w); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/work-centers', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'workCenters').filter(r => visible(u, r))); });
  on('POST', '/api/work-centers', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const w = svc.createWorkCenter(db, u, await body(req)); persist(); send(res, 201, w); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/machines', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'machines').filter(r => visible(u, r))); });
  on('POST', '/api/machines', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const m = svc.createMachine(db, u, await body(req)); persist(); send(res, 201, m); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('PATCH', '/api/machines/:id/status', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'maintenance.manage', u)) return; try { const m = svc.setMachineStatus(db, u, p.id, await body(req)); persist(); send(res, 200, m); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/machines', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'machines').filter(m => visible(u, m))); });
  on('POST', '/api/machines/:id/status', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'shopfloor.downtime', u)) return; const d = await body(req); const m = byId(db, 'machines', p.id); scopeOrg(u, m.orgId); m.status = d.status; m.statusReason = d.reason ?? ''; persist(); send(res, 200, m); });
  on('GET', '/api/warehouses', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'warehouses').filter(w => visible(u, w))); });

  // ---- Planning ----
  on('GET', '/api/plans', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'productionPlans').filter(p => visible(u, p))); });
  on('POST', '/api/plans', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'plan.create', u)) return; try { const p = svc.createPlan(db, u, await body(req)); persist(); send(res, 201, p); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/plans/:id/mrp', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'plan.create', u)) return; try { const r = svc.mrpForPlan(db, u, p.id); persist(); send(res, 200, { run: r.run, requirements: r.requirements, capacity: r.capacity, shortages: r.shortages }); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/plans/:id/transition', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'plan.create', u)) return; try { const plan = svc.transitionPlan(db, u, p.id, (await body(req)).to); persist(); send(res, 200, plan); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/capacity', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'analytics.view', u)) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.workCenterUtilizationReport(db, u, { orgId: q.get('orgId') ?? u.orgId, siteId: q.get('siteId'), windowMinutes: Number(q.get('windowMinutes') ?? 3360) })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/analytics/production', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'analytics.view', u)) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.productionAnalyticsReport(db, u, { orgId: q.get('orgId') ?? u.orgId, siteId: q.get('siteId'), from: q.get('from'), to: q.get('to') })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/audit-logs', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'audit.view', u)) return; send(res, 200, all(db, 'auditLogs').filter(a => visible(u, a)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)); });

  // ---- Inventory ----
  on('GET', '/api/inventory', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.stockPosition(db, u, { orgId: q.get('orgId') ?? u.orgId, siteId: q.get('siteId'), productId: q.get('productId') })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/inventory/movements', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'stockMovements').filter(m => visible(u, m)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)); });
  on('POST', '/api/inventory/receive', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'inventory.receive', u)) return; try { const m = svc.receiveStock(db, u, await body(req)); persist(); send(res, 201, m); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/inventory/reserve', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'inventory.reserve', u)) return; try { const r = svc.reserveStock(db, u, await body(req)); persist(); send(res, 201, r); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/inventory/issue', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'inventory.issue', u)) return; try { const m = svc.issueStock(db, u, await body(req)); persist(); send(res, 201, m); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/inventory/adjust', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'inventory.adjust', u)) return; try { const m = svc.adjustStock(db, u, await body(req)); persist(); send(res, 201, m); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/inventory/transfer', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'inventory.transfer', u)) return; try { const r = svc.transferStock(db, u, await body(req)); persist(); send(res, 201, r); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/inventory/low-stock', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.lowStockReport(db, u, { orgId: q.get('orgId') ?? u.orgId, siteId: q.get('siteId') })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/inventory/batches', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.batchStockForProduct(db, u, { orgId: q.get('orgId') ?? u.orgId, productId: q.get('productId'), siteId: q.get('siteId') })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/inventory/expiry', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.expiryReport(db, u, { orgId: q.get('orgId') ?? u.orgId, siteId: q.get('siteId'), withinDays: Number(q.get('withinDays') ?? 30) })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/inventory/fefo', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.fefoSuggestion(db, u, { orgId: q.get('orgId') ?? u.orgId, productId: q.get('productId'), siteId: q.get('siteId') })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('POST', '/api/inventory/cycle-count', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'inventory.adjust', u)) return; try { const c = svc.runCycleCount(db, u, await body(req)); persist(); send(res, 201, c); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/inventory/cycle-counts', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'cycleCounts').filter(c => visible(u, c))); });

  // ---- Sales orders, vendors, customers ----
  on('GET', '/api/vendors', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'vendors').filter(v => visible(u, v))); });
  on('POST', '/api/vendors', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const v = svc.createVendor(db, u, await body(req)); persist(); send(res, 201, v); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/customers', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'customers').filter(v => visible(u, v))); });
  on('POST', '/api/customers', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'master.manage', u)) return; try { const v = svc.createCustomer(db, u, await body(req)); persist(); send(res, 201, v); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/sales-orders', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'salesOrders').filter(v => visible(u, v))); });
  on('POST', '/api/sales-orders', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'plan.create', u)) return; try { const v = svc.createSalesOrder(db, u, await body(req)); persist(); send(res, 201, v); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/sales-orders/:id/plan', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'plan.create', u)) return; try { const plan = svc.planFromSalesOrder(db, u, p.id); persist(); send(res, 201, plan); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });

  // ---- Kanban / SPC ----
  on('GET', '/api/kanban', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.kanbanBoard(db, u, { orgId: q.get('orgId') ?? u.orgId, siteId: q.get('siteId') })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/spc', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.view', u)) return; const q = new URL(req.url, 'http://x').searchParams; try { send(res, 200, svc.spcReport(db, u, { orgId: q.get('orgId') ?? u.orgId, planId: q.get('planId'), parameterKey: q.get('parameterKey'), siteId: q.get('siteId') })); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });

  // ---- Work orders ----
  on('GET', '/api/work-orders', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'workOrders').filter(w => visible(u, w))); });
  on('GET', '/api/work-orders/:id', async (req, res, p) => {
    const u = needAuth(req, res); if (!u) return;
    try { const wo = byId(db, 'workOrders', p.id); if (!visible(u, wo)) { send(res, 403, { error: 'Access denied' }); return; }
      send(res, 200, { ...wo, operations: find(db, 'workOrderOperations', o => o.workOrderId === wo.id).sort((a, b) => a.seq - b.seq), reports: find(db, 'productionReports', r => r.workOrderId === wo.id), history: find(db, 'auditLogs', a => a.entityId === wo.id) }); }
    catch (e) { send(res, e.status ?? 404, { error: e.message }); }
  });
  on('POST', '/api/work-orders', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'work_order.create', u)) return; try { const wo = svc.createWorkOrder(db, u, await body(req)); persist(); send(res, 201, wo); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/work-orders/:id/transition', async (req, res, p) => {
    const u = needAuth(req, res); if (!u) return;
    const d = await body(req);
    const permMap = { RELEASED: 'work_order.release', IN_PROGRESS: 'shopfloor.report', ON_HOLD: 'work_order.hold', COMPLETED: 'work_order.complete', CLOSED: 'work_order.close', CANCELLED: 'work_order.cancel', PLANNED: 'work_order.create', DRAFT: 'work_order.create' };
    if (!guard(req, res, permMap[d.to] ?? 'work_order.view', u)) return;
    try { const wo = svc.transitionWorkOrder(db, u, p.id, d.to, { override: !!d.override }); persist(); send(res, 200, wo); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); }
  });
  on('POST', '/api/work-orders/:id/auto-reserve', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'inventory.reserve', u)) return; try { const r = svc.autoReserveWorkOrder(db, u, p.id); persist(); send(res, 200, r); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/work-orders/:id/cost', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'costing.view', u)) return; const wo = byId(db, 'workOrders', p.id); send(res, 200, find(db, 'costSheets', c => c.workOrderId === wo.id)); });
  on('POST', '/api/work-orders/:id/cost/estimate', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'costing.calculate', u)) return; try { const c = svc.estimateWorkOrderCost(db, u, p.id); persist(); send(res, 201, c); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('POST', '/api/work-orders/:id/cost/actual', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'costing.calculate', u)) return; try { const c = svc.calculateWorkOrderCost(db, u, p.id); persist(); send(res, 201, c); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('POST', '/api/cost-sheets/:id/approve', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'costing.approve', u)) return; try { const c = svc.approveCost(db, u, p.id); persist(); send(res, 200, c); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });

  // ---- Shop floor ----
  on('POST', '/api/work-orders/:id/operations/:seq/start', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'shopfloor.report', u)) return; try { const op = svc.startOperation(db, u, p.id, Number(p.seq)); persist(); send(res, 200, op); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/work-orders/:id/operations/:seq/complete', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'shopfloor.report', u)) return; try { const op = svc.completeOperation(db, u, p.id, Number(p.seq)); persist(); send(res, 200, op); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/work-orders/:id/report', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'shopfloor.report', u)) return; try { const r = svc.reportProduction(db, u, p.id, await body(req)); persist(); send(res, 201, r); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/downtime', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'shopfloor.downtime', u)) return; try { const d = svc.recordDowntime(db, u, await body(req)); persist(); send(res, 201, d); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('GET', '/api/oee', async (req, res) => { const u = needAuth(req, res); if (!u) return; const q = new URL(req.url, 'http://x').searchParams; send(res, 200, computeOee({ plannedMinutes: Number(q.get('plannedMinutes') ?? 480), runtimeMinutes: Number(q.get('runtimeMinutes') ?? 480), downtimeMinutes: Number(q.get('downtimeMinutes') ?? 0), idealCycleMinutes: Number(q.get('idealCycleMinutes') ?? 5), goodQty: Number(q.get('goodQty') ?? 0), totalQty: Number(q.get('totalQty') ?? 0) })); });

  // ---- Quality ----
  on('GET', '/api/inspection-plans', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'inspectionPlans').filter(p => visible(u, p))); });
  on('POST', '/api/inspection-plans', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.manage', u)) return; try { const p = svc.createInspectionPlan(db, u, await body(req)); persist(); send(res, 201, p); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('POST', '/api/inspections', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.inspect', u)) return; try { const i = svc.performInspection(db, u, await body(req)); persist(); send(res, 201, i); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/ncrs', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'ncrs').filter(n => visible(u, n))); });
  on('POST', '/api/ncrs/:id/disposition', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.disposition', u)) return; try { const n = svc.disposeNcr(db, u, p.id, await body(req)); persist(); send(res, 200, n); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('POST', '/api/capas', async (req, res) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.manage', u)) return; try { const c = svc.createCapa(db, u, await body(req)); persist(); send(res, 201, c); } catch (e) { send(res, e.status ?? 400, { error: e.message }); } });
  on('POST', '/api/ncrs/:id/capa', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.manage', u)) return; try { const c = svc.createCapaFromNcr(db, u, p.id, await body(req)); persist(); send(res, 201, c); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });
  on('GET', '/api/capas', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'capas').filter(c => visible(u, c))); });
  on('GET', '/api/inspections', async (req, res) => { const u = needAuth(req, res); if (!u) return; send(res, 200, all(db, 'inspections').filter(i => visible(u, i))); });
  on('POST', '/api/capas/:id/verify', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.approve', u)) return; const c = svc.verifyCapa(db, u, p.id); persist(); send(res, 200, c); });
  on('POST', '/api/capas/:id/close', async (req, res, p) => { const u = needAuth(req, res); if (!u) return; if (!guard(req, res, 'quality.approve', u)) return; try { const c = svc.closeCapa(db, u, p.id); persist(); send(res, 200, c); } catch (e) { send(res, e.status ?? 400, { error: e.message, code: e.code }); } });

  // ---- Static UI ----
  const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };
  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/') || url.pathname === '/health') {
        for (const r of routes) if (r.method === req.method) { const m = url.pathname.match(r.re); if (m) { await r.handler(req, res, m.groups); logRequest(req, startedAt, res.statusCode); return; } }
        send(res, 404, { error: 'API route not found' }); logRequest(req, startedAt, 404); return;
      }
      const file = path.join(publicDir, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!file.startsWith(publicDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send(res, 404, { error: 'Not found' }); logRequest(req, startedAt, 404); return; }
      securityHeaders(res);
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' });
      res.end(fs.readFileSync(file)); logRequest(req, startedAt, 200);
    } catch (e) { send(res, 500, { error: e.message }); logRequest(req, startedAt, 500); }
  });
  // Graceful shutdown: stop accepting, drain, then exit (persisted on every write).
  server.on('close', () => { try { persist(); } catch { /* already shutting down */ } });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createServer().listen(PORT, () => console.log(`ManufacturingOS listening on http://localhost:${PORT}`));
  const shutdown = (signal) => { console.log(`Received ${signal}, shutting down...`); server.close(() => { process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
