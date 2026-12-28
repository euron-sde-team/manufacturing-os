import { assertSiteAccess, canViewSite, ROLES, ScopeError, scopeOrg } from '@mos/shared';
import type { AuthUser } from '../auth/auth.types';
import { badRequest } from './errors';
import { guardScope } from './errors';

// Thin wrappers over @mos/shared scope helpers that translate ScopeError
// into HTTP exceptions at the service boundary.
export function requireOrg(user: AuthUser, orgId: string): string {
  return guardScope(() => scopeOrg(user, orgId));
}

export function requireSite(user: AuthUser, siteId: string | null | undefined): void {
  if (siteId) guardScope(() => assertSiteAccess(user, siteId));
}

export function visibleOrg(user: AuthUser, orgId: string | undefined | null): boolean {
  if (!orgId) return false;
  try {
    scopeOrg(user, orgId);
    return true;
  } catch (err) {
    if (err instanceof ScopeError) return false;
    throw err;
  }
}

export function canViewRecord(user: AuthUser, orgId: string, siteId?: string | null): boolean {
  return visibleOrg(user, orgId) && (!siteId || canViewSite(user, siteId));
}

// List endpoints default to the caller's own org. SUPER_ADMIN is
// platform-only and must name the org explicitly, so a list never
// silently spans tenants.
export function resolveListOrg(user: AuthUser, queryOrgId?: string): string {
  if (user.role === ROLES.SUPER_ADMIN) {
    if (!queryOrgId) throw badRequest('orgId query parameter is required for SUPER_ADMIN');
    return requireOrg(user, queryOrgId);
  }
  if (queryOrgId) requireOrg(user, queryOrgId);
  if (!user.orgId) throw badRequest('No organization on the authenticated user');
  return user.orgId;
}
