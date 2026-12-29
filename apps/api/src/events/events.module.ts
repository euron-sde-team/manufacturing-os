import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { EventsService, EVENT_QUEUE, EVENT_QUEUE_CONFIG, eventQueueConnection } from './events.service';

@Module({
  imports: [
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
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
