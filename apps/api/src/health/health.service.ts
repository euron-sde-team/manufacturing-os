import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from './redis.service';

export interface HealthReport {
  status: 'ok' | 'down';
  postgres: 'up' | 'down';
  redis: 'up' | 'down';
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async check(): Promise<HealthReport> {
    let postgres: HealthReport['postgres'] = 'down';
    let redis: HealthReport['redis'] = 'down';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      postgres = 'up';
    } catch {
      postgres = 'down';
    }
    try {
      redis = (await this.redis.ping()) ? 'up' : 'down';
    } catch {
      redis = 'down';
    }
    return { status: postgres === 'up' && redis === 'up' ? 'ok' : 'down', postgres, redis };
  }
}
