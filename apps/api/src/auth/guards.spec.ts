import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard, RolesGuard, PermissionGuard, ROLES_KEY, PERMISSIONS_KEY } from './guards';
import { ROLES } from '@mos/shared';

function httpContext(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => (() => undefined),
    getClass: () => class TestController {},
  } as unknown as ExecutionContext;
}

function reflectorWith(key: string, value: unknown): Reflector {
  const reflector = new Reflector();
  jest.spyOn(reflector, 'getAllAndMerge').mockReturnValue(value as never);
  return reflector;
}

describe('AuthGuard', () => {
  const jwt = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '12h' } });
  const guard = new AuthGuard(jwt);

  it('accepts a valid token and attaches the principal', () => {
    const token = jwt.sign({ sub: 'u1', email: 'a@x.local', name: 'A', role: ROLES.OPERATOR, orgId: 'org_alpha', siteIds: ['site_pune'] });
    const req: { headers: { authorization: string }; user?: { role: string } } = { headers: { authorization: `Bearer ${token}` } };
    expect(guard.canActivate(httpContext(req))).toBe(true);
    expect(req).toHaveProperty('user');
    expect((req.user as { role: string }).role).toBe('OPERATOR');
  });

  it('rejects a missing Authorization header with 401', () => {
    expect(() => guard.canActivate(httpContext({ headers: {} }))).toThrow(UnauthorizedException);
  });

  it('rejects a malformed token with 401', () => {
    const req = { headers: { authorization: 'Bearer not-a-jwt' } };
    expect(() => guard.canActivate(httpContext(req))).toThrow(UnauthorizedException);
  });

  it('rejects an expired token with 401', () => {
    const expired = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '-1s' } });
    const token = expired.sign({ sub: 'u1', email: 'a@x.local', name: 'A', role: ROLES.OPERATOR, orgId: 'org_alpha', siteIds: [] });
    const req = { headers: { authorization: `Bearer ${token}` } };
    expect(() => guard.canActivate(httpContext(req))).toThrow(UnauthorizedException);
  });
});

describe('RolesGuard', () => {
  it('allows a listed role', () => {
    const guard = new RolesGuard(reflectorWith(ROLES_KEY, [ROLES.ORG_ADMIN, ROLES.SITE_MANAGER]));
    expect(guard.canActivate(httpContext({ user: { role: ROLES.SITE_MANAGER } }))).toBe(true);
  });

  it('forbids an unlisted role with 403', () => {
    const guard = new RolesGuard(reflectorWith(ROLES_KEY, [ROLES.ORG_ADMIN]));
    expect(() => guard.canActivate(httpContext({ user: { role: ROLES.OPERATOR } }))).toThrow(ForbiddenException);
  });

  it('requires authentication before checking roles', () => {
    const guard = new RolesGuard(reflectorWith(ROLES_KEY, [ROLES.ORG_ADMIN]));
    expect(() => guard.canActivate(httpContext({}))).toThrow(UnauthorizedException);
  });

  it('passes when no roles are declared', () => {
    const guard = new RolesGuard(reflectorWith(ROLES_KEY, undefined));
    expect(guard.canActivate(httpContext({ user: { role: ROLES.OPERATOR } }))).toBe(true);
  });
});

describe('PermissionGuard', () => {
  it('allows a role that holds the permission', () => {
    const guard = new PermissionGuard(reflectorWith(PERMISSIONS_KEY, ['work_order.release']));
    expect(guard.canActivate(httpContext({ user: { role: ROLES.SITE_MANAGER } }))).toBe(true);
  });

  it('forbids a role missing the permission (operator cannot release)', () => {
    const guard = new PermissionGuard(reflectorWith(PERMISSIONS_KEY, ['work_order.release']));
    expect(() => guard.canActivate(httpContext({ user: { role: ROLES.OPERATOR } }))).toThrow(ForbiddenException);
  });

  it('allows Super Admin via the wildcard', () => {
    const guard = new PermissionGuard(reflectorWith(PERMISSIONS_KEY, ['org.manage']));
    expect(guard.canActivate(httpContext({ user: { role: ROLES.SUPER_ADMIN } }))).toBe(true);
  });
});
