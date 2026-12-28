// Persistence: in-memory Maps persisted atomically to data/db.json.
// Every tenant-owned record carries orgId; site-owned records carry siteId.
// Stock balances are derived from the immutable stock_movements ledger.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

export const COLLECTIONS = [
  'users', 'orgs', 'sites', 'departments', 'productionLines', 'workCenters', 'machines',
  'products', 'bomHeaders', 'bomItems', 'routings', 'routingOperations',
  'productionPlans', 'mrpRuns', 'materialRequirements', 'warehouses', 'stockMovements',
  'reservations', 'workOrders', 'workOrderOperations', 'productionReports', 'downtimeEvents',
  'inspectionPlans', 'inspections', 'ncrs', 'capas', 'costSheets', 'auditLogs', 'subscriptions',
  'domainEvents', 'vendors', 'customers', 'salesOrders', 'cycleCounts',
];

export function createDb() {
  const db = {};
  for (const c of COLLECTIONS) db[c] = new Map();
  db._seq = {};
  return db;
}
export const uid = (p = 'id') => `${p}_${crypto.randomBytes(8).toString('hex')}`;
export function nextNumber(db, key, start = 1001) {
  db._seq[key] = (db._seq[key] ?? start - 1) + 1;
  return db._seq[key];
}
export function insert(db, coll, record) {
  const rec = { id: record.id ?? uid(coll), ...record, createdAt: record.createdAt ?? new Date().toISOString() };
  db[coll].set(rec.id, rec);
  return rec;
}
export const get = (db, coll, id) => db[coll].get(id);
export const remove = (db, coll, id) => db[coll].delete(id);
export const all = (db, coll) => [...db[coll].values()];
export function find(db, coll, pred) { return all(db, coll).filter(pred); }
export function byId(db, coll, id) {
  const r = get(db, coll, id);
  if (!r) throw Object.assign(new Error(`${coll} not found: ${id}`), { status: 404, code: 'NOT_FOUND' });
  return r;
}
export function save(db, file) {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ collections: Object.fromEntries(COLLECTIONS.map(c => [c, [...db[c].values()]])), seq: db._seq }, null, 2));
  fs.renameSync(tmp, file);
}
export function load(file) {
  if (!file || !fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const db = createDb();
    for (const c of COLLECTIONS) for (const r of data.collections?.[c] ?? []) db[c].set(r.id, r);
    db._seq = data.seq ?? {};
    return db;
  } catch { return null; }
}
export const defaultDbFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'db.json');
