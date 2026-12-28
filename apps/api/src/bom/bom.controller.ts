import {
  Body,
  HttpCode,
  HttpStatus,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { BomService } from './bom.service';
import { CreateBomDto, UpdateBomItemDto } from './dto/bom.dto';

@Controller('boms')
@UseGuards(AuthGuard)
export class BomController {
  constructor(private readonly bom: BomService) {}

  @Get()
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  list(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('parentProductId') parentProductId?: string,
    @Query('status') status?: string,
  ) {
    return this.bom.list(user, { orgId, siteId, parentProductId, status });
  }

  @Get(':id')
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  getById(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bom.getById(user, id);
  }

  @Get(':id/explode')
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  explode(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('quantity') quantity?: string,
  ) {
    return this.bom.explode(user, id, Number(quantity ?? 1));
  }

  @Post()
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBomDto) {
    return this.bom.create(user, dto);
  }

  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  release(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bom.release(user, id);
  }

  @Post(':id/obsolete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  obsolete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bom.obsolete(user, id);
  }

  @Post(':id/items')
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  addItem(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: { componentId: string; qtyPerParent: number; scrapPct?: number },
  ) {
    return this.bom.addItem(user, id, dto);
  }

  @Patch(':id/items/:itemId')
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  updateItem(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateBomItemDto,
  ) {
    return this.bom.updateItem(user, id, itemId, dto);
  }

  @Delete(':id/items/:itemId')
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  removeItem(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.bom.removeItem(user, id, itemId);
  }
}
