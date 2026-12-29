import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from '../auth/auth.module';
import { EventsGateway } from './events.gateway';
import { EventsConsumer } from './events-consumer';
import { GatewayService } from './gateway.service';
import { EVENT_QUEUE, EVENT_QUEUE_CONFIG, eventQueueConnection } from '../events/events.service';

@Module({
  imports: [
    AuthModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ connection: eventQueueConnection(config) }),
    }),
    BullModule.registerQueueAsync({
      name: EVENT_QUEUE,
      inject: [ConfigService],
      useFactory: (_config: ConfigService) => ({ ...EVENT_QUEUE_CONFIG }),
    }),
  ],
  providers: [GatewayService, EventsConsumer, EventsGateway],
})
export class GatewayModule {}
