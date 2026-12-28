import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { PlanningService } from './planning.service';
import { CreatePlanDto, RunMrpDto, TransitionPlanDto } from './dto/plan.dto';

@Controller()
@UseGuards(AuthGuard)
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}

  @Get('plans')
  @RequirePermissions('plan.view')
  @UseGuards(PermissionGuard)
  listPlans(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('productId') productId?: string,
    @Query('status') status?: string,
  ) {
    return this.planning.listPlans(user, { orgId, siteId, productId, status });
  }

  @Get('plans/:id')
  @RequirePermissions('plan.view')
  @UseGuards(PermissionGuard)
  getPlan(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.planning.getPlan(user, id);
  }

  @Post('plans')
  @RequirePermissions('plan.create')
  @UseGuards(PermissionGuard)
  createPlan(@CurrentUser() user: AuthUser, @Body() dto: CreatePlanDto) {
    return this.planning.createPlan(user, dto);
  }

  @Post('plans/:id/mrp')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('plan.create')
  @UseGuards(PermissionGuard)
  mrpForPlan(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.planning.mrpForPlan(user, id);
  }

  @Post('plans/:id/transition')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('plan.create')
  @UseGuards(PermissionGuard)
  transitionPlan(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: TransitionPlanDto) {
    return this.planning.transitionPlan(user, id, dto.to);
  }

  @Post('mrp')
  @RequirePermissions('plan.create')
  @UseGuards(PermissionGuard)
  runMrp(@CurrentUser() user: AuthUser, @Body() dto: RunMrpDto) {
    return this.planning.runMrp(user, dto);
  }

  @Get('mrp/:id')
  @RequirePermissions('plan.view')
  @UseGuards(PermissionGuard)
  getMrpRun(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.planning.getMrpRun(user, id);
  }

  @Get('work-centers/utilization')
  @RequirePermissions('analytics.view')
  @UseGuards(PermissionGuard)
  workCenterUtilization(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('windowMinutes') windowMinutes?: string,
  ) {
    return this.planning.workCenterUtilization(user, {
      orgId,
      siteId,
      windowMinutes: windowMinutes ? Number(windowMinutes) : undefined,
    });
  }
}
