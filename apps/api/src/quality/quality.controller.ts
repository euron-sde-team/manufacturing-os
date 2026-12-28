import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { QualityService } from './quality.service';
import {
  CreateCapaDto,
  CreateCapaFromNcrDto,
  CreateInspectionPlanDto,
  DisposeNcrDto,
  PerformInspectionDto,
} from './dto/quality.dto';

@Controller()
@UseGuards(AuthGuard)
export class QualityController {
  constructor(private readonly quality: QualityService) {}

  @Get('inspection-plans')
  @RequirePermissions('quality.view')
  @UseGuards(PermissionGuard)
  listPlans(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('productId') productId?: string,
  ) {
    return this.quality.listInspectionPlans(user, { orgId, siteId, productId });
  }

  @Post('inspection-plans')
  @RequirePermissions('quality.manage')
  @UseGuards(PermissionGuard)
  createPlan(@CurrentUser() user: AuthUser, @Body() dto: CreateInspectionPlanDto) {
    return this.quality.createInspectionPlan(user, dto);
  }

  @Post('inspections')
  @RequirePermissions('quality.inspect')
  @UseGuards(PermissionGuard)
  perform(@CurrentUser() user: AuthUser, @Body() dto: PerformInspectionDto) {
    return this.quality.performInspection(user, dto);
  }

  @Get('ncrs')
  @RequirePermissions('quality.view')
  @UseGuards(PermissionGuard)
  listNcrs(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('status') status?: string,
  ) {
    return this.quality.listNcrs(user, { orgId, siteId, status });
  }

  @Post('ncrs/:id/dispose')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('quality.disposition')
  @UseGuards(PermissionGuard)
  dispose(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: DisposeNcrDto) {
    return this.quality.disposeNcr(user, id, dto);
  }

  @Post('capas')
  @RequirePermissions('quality.manage')
  @UseGuards(PermissionGuard)
  createCapa(@CurrentUser() user: AuthUser, @Body() dto: CreateCapaDto) {
    return this.quality.createCapa(user, dto);
  }

  @Post('ncrs/:id/capa')
  @RequirePermissions('quality.manage')
  @UseGuards(PermissionGuard)
  createCapaFromNcr(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreateCapaFromNcrDto) {
    return this.quality.createCapaFromNcr(user, id, dto);
  }

  @Post('capas/:id/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('quality.approve')
  @UseGuards(PermissionGuard)
  verifyCapa(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.quality.verifyCapa(user, id);
  }

  @Post('capas/:id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('quality.approve')
  @UseGuards(PermissionGuard)
  closeCapa(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.quality.closeCapa(user, id);
  }

  @Get('capas')
  @RequirePermissions('quality.view')
  @UseGuards(PermissionGuard)
  listCapas(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('ncrId') ncrId?: string,
  ) {
    return this.quality.listCapas(user, { orgId, siteId, ncrId });
  }

  @Get('spc')
  @RequirePermissions('quality.view')
  @UseGuards(PermissionGuard)
  spc(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('planId') planId: string = '',
    @Query('parameterKey') parameterKey: string = '',
  ) {
    return this.quality.spcChart(user, { orgId, siteId, planId, parameterKey });
  }
}
