import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { RoutingsService } from './routings.service';
import { CreateRoutingDto, RoutingOperationDto } from './dto/routing.dto';

@Controller('routings')
@UseGuards(AuthGuard)
export class RoutingsController {
  constructor(private readonly routings: RoutingsService) {}

  @Get()
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  list(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('productId') productId?: string,
    @Query('status') status?: string,
  ) {
    return this.routings.list(user, { orgId, siteId, productId, status });
  }

  @Get(':id')
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  getById(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.routings.getById(user, id);
  }

  @Post()
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRoutingDto) {
    return this.routings.create(user, dto);
  }

  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  release(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.routings.release(user, id);
  }

  @Post(':id/obsolete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  obsolete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.routings.obsolete(user, id);
  }

  @Post(':id/operations')
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  addOperation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RoutingOperationDto,
  ) {
    return this.routings.addOperation(user, id, dto);
  }
}
