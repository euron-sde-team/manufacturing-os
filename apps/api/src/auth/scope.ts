// Re-export of the shared tenancy scope helpers (single source of truth in
// @mos/shared). Auth specs and future services import from here.
export { assertSiteAccess, canViewSite, scopeOrg, scopeSite, ScopeError } from '@mos/shared';
export type { ScopedUser } from '@mos/shared';
