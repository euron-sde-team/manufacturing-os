import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { WorkOrdersService } from './work-orders.service';
import { CreateWorkOrderDto, RecordDowntimeDto, ReportProductionDto, TransitionWorkOrderDto } from './dto/work-order.dto';

@Controller()
@UseGuards(AuthGuard)
export class WorkOrdersController {
  constructor(private readonly workOrders: WorkOrdersService) {}

  @Get('work-orders')
  @RequirePermissions('work_order.view')
  @UseGuards(PermissionGuard)
  list(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('productId') productId?: string,
    @Query('status') status?: string,
  ) {
    return this.workOrders.listWorkOrders(user, { orgId, siteId, productId, status });
  }

  @Get('work-orders/:id')
  @RequirePermissions('work_order.view')
  @UseGuards(PermissionGuard)
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.workOrders.getWorkOrder(user, id);
  }

  @Post('work-orders')
  @RequirePermissions('work_order.create')
  @UseGuards(PermissionGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkOrderDto) {
    return this.workOrders.createWorkOrder(user, dto);
  }

  @Post('work-orders/:id/transition')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('work_order.release')
  @UseGuards(PermissionGuard)
  transition(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: TransitionWorkOrderDto) {
    return this.workOrders.transitionWorkOrder(user, id, dto.to, { override: dto.override });
  }

  @Post('work-orders/:id/auto-reserve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('work_order.release')
  @UseGuards(PermissionGuard)
  autoReserve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.workOrders.autoReserveWorkOrder(user, id);
  }

  @Post('work-orders/:id/operations/:seq/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shopfloor.report')
  @UseGuards(PermissionGuard)
  startOperation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('seq', ParseIntPipe) seq: number) {
    return this.workOrders.startOperation(user, id, seq);
  }

  @Post('work-orders/:id/operations/:seq/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shopfloor.report')
  @UseGuards(PermissionGuard)
  completeOperation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('seq', ParseIntPipe) seq: number) {
    return this.workOrders.completeOperation(user, id, seq);
  }

  @Post('work-orders/:id/report')
  @RequirePermissions('shopfloor.report')
  @UseGuards(PermissionGuard)
  report(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReportProductionDto) {
    return this.workOrders.reportProduction(user, id, dto);
  }

  @Post('downtime')
  @RequirePermissions('shopfloor.report')
  @UseGuards(PermissionGuard)
  downtime(@CurrentUser() user: AuthUser, @Body() dto: RecordDowntimeDto) {
    return this.workOrders.recordDowntime(user, dto);
  }

  @Get('work-orders-kanban')
  @RequirePermissions('work_order.view')
  @UseGuards(PermissionGuard)
  kanban(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
  ) {
    return this.workOrders.kanban(user, { orgId, siteId });
  }

  @Get('oee')
  @RequirePermissions('analytics.view')
  @UseGuards(PermissionGuard)
  oee(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('windowMinutes') windowMinutes?: string,
    @Query('idealCycleMinutes') idealCycleMinutes?: string,
  ) {
    return this.workOrders.oee(user, {
      orgId,
      siteId,
      windowMinutes: windowMinutes ? Number(windowMinutes) : undefined,
      idealCycleMinutes: idealCycleMinutes ? Number(idealCycleMinutes) : undefined,
    });
  }
}
