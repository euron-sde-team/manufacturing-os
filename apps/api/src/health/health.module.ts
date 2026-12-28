import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { RedisService } from './redis.service';

@Module({
  controllers: [HealthController],
  providers: [HealthService, RedisService],
})
export class HealthModule {}
