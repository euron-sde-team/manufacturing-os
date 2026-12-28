import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

// Lazily connects on first use so the API boots and answers /health even
// before Redis is reachable; a dead Redis only marks the health check down.
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    // No eager connect: ping() connects on demand.
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) await this.client.quit().catch(() => undefined);
  }

  private getClient(): Redis {
    if (!this.client) {
      this.client = new Redis(this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6380', {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableReadyCheck: false,
      });
      this.client.on('error', (err) => this.logger.warn(`Redis connection error: ${err.message}`));
    }
    return this.client;
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.getClient().ping()) === 'PONG';
    } catch {
      return false;
    }
  }
}
