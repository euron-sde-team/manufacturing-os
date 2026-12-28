import { assertSiteAccess, canViewSite, scopeOrg, ScopeError } from './scope';

const alpha = { id: 'u1', role: 'ORG_ADMIN', orgId: 'org_alpha', siteIds: [] as string[] };
const puneManager = { id: 'u2', role: 'SITE_MANAGER', orgId: 'org_alpha', siteIds: ['site_pune'] };
const nashikManager = { id: 'u3', role: 'SITE_MANAGER', orgId: 'org_alpha', siteIds: ['site_nashik'] };
const superAdmin = { id: 'u0', role: 'SUPER_ADMIN', orgId: null as string | null, siteIds: [] as string[] };
const betaUser = { id: 'u4', role: 'ORG_ADMIN', orgId: 'org_beta', siteIds: [] as string[] };

describe('tenancy scope helpers (ported from v1 auth.test.js)', () => {
  it('lets a tenant user act only inside their own org', () => {
    expect(scopeOrg(alpha, 'org_alpha')).toBe('org_alpha');
    expect(() => scopeOrg(alpha, 'org_beta')).toThrow(
      expect.objectContaining({ code: 'ORG_SCOPE_DENIED', status: 403 }),
    );
  });

  it('lets the Super Admin address any org (platform-only)', () => {
    expect(scopeOrg(superAdmin, 'org_alpha')).toBe('org_alpha');
    expect(scopeOrg(superAdmin, 'org_beta')).toBe('org_beta');
  });

  it('refuses a Pune site manager a Nashik site, and vice versa', () => {
    expect(() => assertSiteAccess(puneManager, 'site_nashik')).toThrow(
      expect.objectContaining({ code: 'SITE_SCOPE_DENIED', status: 403 }),
    );
    expect(() => assertSiteAccess(nashikManager, 'site_pune')).toThrow(
      expect.objectContaining({ code: 'SITE_SCOPE_DENIED', status: 403 }),
    );
    expect(assertSiteAccess(puneManager, 'site_pune')).toBe('site_pune');
    expect(canViewSite(puneManager, 'site_nashik')).toBe(false);
    expect(canViewSite(puneManager, 'site_pune')).toBe(true);
  });

  it('treats empty siteIds as all sites in the org', () => {
    expect(canViewSite(alpha, 'site_nashik')).toBe(true);
    expect(canViewSite(betaUser, 'site_pune')).toBe(true);
  });

  it('throws ScopeError, a real Error with status and code', () => {
    try {
      scopeOrg(alpha, 'org_beta');
      fail('expected scopeOrg to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ScopeError);
      expect(err).toBeInstanceOf(Error);
      expect((err as ScopeError).status).toBe(403);
    }
  });
});
