import { Injectable, Logger, UnauthorizedException, HttpException, HttpStatus } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, JwtPayload } from './auth.types';
import { DUMMY_HASH, verifyPassword } from './passwords';

export interface LoginResult {
  token: string;
  user: AuthUser;
}

// Per-IP failed-login rate limiting (v1 behaviour): 5 failures per 10
// minutes; the next failure returns 429. A successful login clears the
// counter. In-memory, per process; resets on restart.
export class LoginRateLimiter {
  private attempts = new Map<string, { count: number; firstAt: number }>();

  constructor(
    private readonly limit = 5,
    private readonly windowMs = 10 * 60 * 1000,
  ) {}

  isLimited(ip: string): boolean {
    const rec = this.attempts.get(ip);
    if (!rec) return false;
    if (Date.now() - rec.firstAt > this.windowMs) {
      this.attempts.delete(ip);
      return false;
    }
    return rec.count >= this.limit;
  }

  recordFailure(ip: string): void {
    const now = Date.now();
    const rec = this.attempts.get(ip);
    if (!rec || now - rec.firstAt > this.windowMs) {
      this.attempts.set(ip, { count: 1, firstAt: now });
    } else {
      rec.count += 1;
    }
  }

  reset(ip: string): void {
    this.attempts.delete(ip);
  }
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  readonly rateLimiter = new LoginRateLimiter();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string, ip: string): Promise<LoginResult> {
    if (this.rateLimiter.isLimited(ip)) {
      throw new HttpException('Too many failed login attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    // Always run a bcrypt compare so unknown emails and wrong passwords
    // cost the same and return the same generic 401.
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.active || !ok) {
      this.rateLimiter.recordFailure(ip);
      throw new UnauthorizedException('Invalid email or password');
    }
    this.rateLimiter.reset(ip);
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      orgId: user.orgId,
      siteIds: user.siteIds ?? [],
    };
    const token = this.jwt.sign(payload);
    this.logger.log(`Login succeeded: ${user.email} (${user.role})`);
    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        orgId: user.orgId,
        siteIds: user.siteIds ?? [],
        active: user.active,
      },
    };
  }

  async getMe(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.active) throw new UnauthorizedException('Invalid or expired token');
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      orgId: user.orgId,
      siteIds: user.siteIds ?? [],
      active: user.active,
    };
  }

}
