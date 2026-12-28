import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { MastersService } from './masters.service';
import {
  CreateMachineDto,
  CreateWarehouseDto,
  CreateWorkCenterDto,
  SetMachineStatusDto,
} from './dto/create-master.dto';

@Controller()
@UseGuards(AuthGuard)
export class MastersController {
  constructor(private readonly masters: MastersService) {}

  // ---- Warehouses ----
  @Get('warehouses')
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  listWarehouses(@CurrentUser() user: AuthUser, @Query('orgId') orgId?: string, @Query('siteId') siteId?: string) {
    return this.masters.listWarehouses(user, { orgId, siteId });
  }

  @Post('warehouses')
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  createWarehouse(@CurrentUser() user: AuthUser, @Body() dto: CreateWarehouseDto) {
    return this.masters.createWarehouse(user, dto);
  }

  // ---- Work centres ----
  @Get('work-centers')
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  listWorkCenters(@CurrentUser() user: AuthUser, @Query('orgId') orgId?: string, @Query('siteId') siteId?: string) {
    return this.masters.listWorkCenters(user, { orgId, siteId });
  }

  @Post('work-centers')
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  createWorkCenter(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkCenterDto) {
    return this.masters.createWorkCenter(user, dto);
  }

  // ---- Machines ----
  @Get('machines')
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  listMachines(@CurrentUser() user: AuthUser, @Query('orgId') orgId?: string, @Query('siteId') siteId?: string) {
    return this.masters.listMachines(user, { orgId, siteId });
  }

  @Post('machines')
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  createMachine(@CurrentUser() user: AuthUser, @Body() dto: CreateMachineDto) {
    return this.masters.createMachine(user, dto);
  }

  @Patch('machines/:id/status')
  @RequirePermissions('maintenance.manage')
  @UseGuards(PermissionGuard)
  setMachineStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SetMachineStatusDto) {
    return this.masters.setMachineStatus(user, id, dto);
  }
}
