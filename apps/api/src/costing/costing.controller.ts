import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { CostingService } from './costing.service';

@Controller()
@UseGuards(AuthGuard)
export class CostingController {
  constructor(private readonly costing: CostingService) {}

  @Post('work-orders/:id/estimate-cost')
  @RequirePermissions('costing.calculate')
  @UseGuards(PermissionGuard)
  estimate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.costing.estimateWorkOrderCost(user, id);
  }

  @Post('work-orders/:id/calculate-cost')
  @RequirePermissions('costing.calculate')
  @UseGuards(PermissionGuard)
  calculate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.costing.calculateWorkOrderCost(user, id);
  }

  @Post('cost-sheets/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('costing.approve')
  @UseGuards(PermissionGuard)
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.costing.approveCost(user, id);
  }

  @Get('cost-sheets')
  @RequirePermissions('costing.view')
  @UseGuards(PermissionGuard)
  list(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('workOrderId') workOrderId?: string,
    @Query('type') type?: string,
  ) {
    return this.costing.listCostSheets(user, { orgId, siteId, workOrderId, type });
  }
}
