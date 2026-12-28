import { HttpException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService, LoginRateLimiter } from './auth.service';
import { hashPassword } from './passwords';
import { ROLES } from '@mos/shared';

interface FakeUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: string;
  orgId: string | null;
  siteIds: string[];
  active: boolean;
}

function makePrisma(users: FakeUser[]) {
  return {
    user: {
      findUnique: jest.fn(async ({ where }: { where: { email?: string; id?: string } }) =>
        where.email ? users.find((u) => u.email === where.email) ?? null : users.find((u) => u.id === where.id) ?? null,
      ),
    },
  } as never;
}

describe('AuthService.login (fake Prisma, real bcrypt)', () => {
  const jwt = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '12h' } });

  it('signs a JWT for a valid user and never returns the hash', async () => {
    const hash = await hashPassword('Alpha@123');
    const service = new AuthService(
      makePrisma([{ id: 'u1', email: 'admin@alpha.local', passwordHash: hash, name: 'Alpha Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: true }]),
      jwt,
    );
    const result = await service.login('admin@alpha.local', 'Alpha@123', '127.0.0.1');
    expect(result.token).toBeTruthy();
    expect(result.user).toEqual(expect.objectContaining({ id: 'u1', role: ROLES.ORG_ADMIN, orgId: 'org_alpha' }));
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(jwt.verify(result.token)).toEqual(expect.objectContaining({ sub: 'u1' }));
  });

  it('returns the same generic 401 for a wrong password and an unknown email', async () => {
    const hash = await hashPassword('Alpha@123');
    const service = new AuthService(
      makePrisma([{ id: 'u1', email: 'admin@alpha.local', passwordHash: hash, name: 'Alpha Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: true }]),
      jwt,
    );
    await expect(service.login('admin@alpha.local', 'Wrong@123', '127.0.0.1')).rejects.toThrow(UnauthorizedException);
    await expect(service.login('nobody@alpha.local', 'Alpha@123', '127.0.0.1')).rejects.toThrow(UnauthorizedException);
  });

  it('refuses a disabled user even with the right password', async () => {
    const hash = await hashPassword('Alpha@123');
    const service = new AuthService(
      makePrisma([{ id: 'u1', email: 'admin@alpha.local', passwordHash: hash, name: 'Alpha Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: false }]),
      jwt,
    );
    await expect(service.login('admin@alpha.local', 'Alpha@123', '127.0.0.1')).rejects.toThrow(UnauthorizedException);
  });

  it('rate-limits after 5 failures and clears on success', async () => {
    const hash = await hashPassword('Alpha@123');
    const service = new AuthService(
      makePrisma([{ id: 'u1', email: 'admin@alpha.local', passwordHash: hash, name: 'Alpha Admin', role: ROLES.ORG_ADMIN, orgId: 'org_alpha', siteIds: [], active: true }]),
      jwt,
    );
    for (let i = 0; i < 5; i++) {
      await expect(service.login('admin@alpha.local', 'Wrong@123', '9.9.9.9')).rejects.toThrow(UnauthorizedException);
    }
    await expect(service.login('admin@alpha.local', 'Wrong@123', '9.9.9.9')).rejects.toMatchObject({ status: 429 });
    // Locked out: even the right password is refused until the window ends.
    await expect(service.login('admin@alpha.local', 'Alpha@123', '9.9.9.9')).rejects.toMatchObject({ status: 429 });
    // A successful login clears the counter (e.g. after the window).
    service.rateLimiter.reset('9.9.9.9');
    const result = await service.login('admin@alpha.local', 'Alpha@123', '9.9.9.9');
    expect(result.token).toBeTruthy();
    expect(service.rateLimiter.isLimited('9.9.9.9')).toBe(false);
  });
});

describe('LoginRateLimiter boundary', () => {
  it('allows exactly 5 failures, then blocks', () => {
    const limiter = new LoginRateLimiter(5, 10 * 60 * 1000);
    for (let i = 0; i < 5; i++) {
      expect(limiter.isLimited('1.1.1.1')).toBe(false);
      limiter.recordFailure('1.1.1.1');
    }
    expect(limiter.isLimited('1.1.1.1')).toBe(true);
  });

  it('tracks IPs independently', () => {
    const limiter = new LoginRateLimiter(2, 10 * 60 * 1000);
    expect(limiter.isLimited('a')).toBe(false);
    limiter.recordFailure('a');
    limiter.recordFailure('a');
    expect(limiter.isLimited('a')).toBe(true);
    expect(limiter.isLimited('b')).toBe(false);
  });

  it('clears on reset', () => {
    const limiter = new LoginRateLimiter(1, 10 * 60 * 1000);
    limiter.recordFailure('a');
    expect(limiter.isLimited('a')).toBe(true);
    limiter.reset('a');
    expect(limiter.isLimited('a')).toBe(false);
  });
});
