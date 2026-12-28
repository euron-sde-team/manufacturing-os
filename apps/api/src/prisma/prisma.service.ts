import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// Connection is lazy on purpose: the API must boot and answer /health
// before migrations have run. Services call $connect() (idempotent via
// Prisma) when they first need the database.
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
