import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { ProductsModule } from './products/products.module';
import { MastersModule } from './masters/masters.module';
import { BomModule } from './bom/bom.module';
import { RoutingsModule } from './routings/routings.module';
import { PlanningModule } from './planning/planning.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }),
    PrismaModule,
    HealthModule,
    AuthModule,
    ProductsModule,
    MastersModule,
    BomModule,
    RoutingsModule,
    PlanningModule,
  ],
})
export class AppModule {}
