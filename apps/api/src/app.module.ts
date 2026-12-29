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
import { InventoryModule } from './inventory/inventory.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';
import { QualityModule } from './quality/quality.module';
import { CostingModule } from './costing/costing.module';
import { EventsModule } from './events/events.module';
import { GatewayModule } from './gateway/gateway.module';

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
    InventoryModule,
    WorkOrdersModule,
    QualityModule,
    CostingModule,
    EventsModule,
    GatewayModule,
  ],
})
export class AppModule {}
