// Auth: salted SHA-256 password hashing + opaque session tokens (no external deps).
// RBAC: roles map to permission strings; memberships scope a user to an org + sites.
import crypto from 'node:crypto';
import { get, insert, find, byId, uid } from './store.js';
import { ROLES } from '@manufacturing-mes/shared-types';
import { ROLE_PERMISSIONS } from '@manufacturing-mes/permissions';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.createHash('sha256').update(`${salt}:${password}`).digest('hex') };
}
export function verifyPassword(password, salt, hash) {
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(crypto.createHash('sha256').update(`${salt}:${password}`).digest('hex')));
}

export function createUser(db, { email, password, name, role, orgId, siteIds = [], active = true }) {
  const { salt, hash } = hashPassword(password);
  return insert(db, 'users', { email: email.toLowerCase(), passwordSalt: salt, passwordHash: hash, name, role, orgId, siteIds, active });
}

export function login(db, email, password) {
  const user = find(db, 'users', u => u.email === String(email).toLowerCase())[0];
  if (!user || !user.active || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    throw Object.assign(new Error('Invalid email or password'), { status: 401, code: 'INVALID_CREDENTIALS' });
  }
  const token = uid('tok');
  user._tokens = user._tokens ?? {};
  user._tokens[token] = new Date(Date.now() + 12 * 3600e3).toISOString();
  return { token, user: publicUser(user) };
}

export function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, orgId: u.orgId, siteIds: u.siteIds ?? [], active: u.active };
}

export function authenticate(db, req) {
  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw Object.assign(new Error('Authentication required'), { status: 401, code: 'UNAUTHENTICATED' });
  for (const u of db.users.values()) {
    if (u._tokens?.[token] && new Date(u._tokens[token]) > new Date()) return publicUser(u);
  }
  throw Object.assign(new Error('Invalid or expired token'), { status: 401, code: 'UNAUTHENTICATED' });
}

export function requirePermission(user, permission) {
  const perms = ROLE_PERMISSIONS[user.role] ?? [];
  if (!perms.includes('*') && !perms.includes(permission)) {
    throw Object.assign(new Error(`Permission denied: ${permission}`), { status: 403, code: 'PERMISSION_DENIED', permission });
  }
}

// Organization isolation: non-super-admin users can only touch records of their org.
export function scopeOrg(user, orgId) {
  if (user.role === ROLES.SUPER_ADMIN) return orgId;
  if (!user.orgId || user.orgId !== orgId) throw Object.assign(new Error('Organization access denied'), { status: 403, code: 'ORG_SCOPE_DENIED' });
  return orgId;
}

// Site authorization: users with siteIds may only access those sites; empty siteIds = all sites in their org.
export function scopeSite(user, siteId) {
  if (siteId && (user.siteIds ?? []).length > 0 && !user.siteIds.includes(siteId)) {
    throw Object.assign(new Error('Site access denied'), { status: 403, code: 'SITE_SCOPE_DENIED' });
  }
  return siteId;
}
export function assertSiteAccess(user, siteId) { scopeSite(user, siteId); return siteId; }

export function canViewSite(user, siteId) {
  return user.role === ROLES.SUPER_ADMIN || (user.siteIds ?? []).length === 0 || (user.siteIds ?? []).includes(siteId);
}
export { byId, get };
