import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { InventoryService } from './inventory.service';
import {
  AdjustStockDto,
  CycleCountDto,
  IssueStockDto,
  ReceiveStockDto,
  ReserveStockDto,
  TransferStockDto,
} from './dto/inventory.dto';

@Controller('inventory')
@UseGuards(AuthGuard)
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @RequirePermissions('inventory.view')
  @UseGuards(PermissionGuard)
  stockPosition(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('productId') productId?: string,
  ) {
    return this.inventory.stockPosition(user, { orgId, siteId, productId });
  }

  @Get('movements')
  @RequirePermissions('inventory.view')
  @UseGuards(PermissionGuard)
  listMovements(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
  ) {
    return this.inventory.listMovements(user, { orgId, siteId });
  }

  @Post('receive')
  @RequirePermissions('inventory.receive')
  @UseGuards(PermissionGuard)
  receive(@CurrentUser() user: AuthUser, @Body() dto: ReceiveStockDto) {
    return this.inventory.receiveStock(user, dto);
  }

  @Post('reserve')
  @RequirePermissions('inventory.reserve')
  @UseGuards(PermissionGuard)
  reserve(@CurrentUser() user: AuthUser, @Body() dto: ReserveStockDto) {
    return this.inventory.reserveStock(user, dto);
  }

  @Post('issue')
  @RequirePermissions('inventory.issue')
  @UseGuards(PermissionGuard)
  issue(@CurrentUser() user: AuthUser, @Body() dto: IssueStockDto) {
    return this.inventory.issueStock(user, dto);
  }

  @Post('adjust')
  @RequirePermissions('inventory.adjust')
  @UseGuards(PermissionGuard)
  adjust(@CurrentUser() user: AuthUser, @Body() dto: AdjustStockDto) {
    return this.inventory.adjustStock(user, dto);
  }

  @Post('transfer')
  @RequirePermissions('inventory.transfer')
  @UseGuards(PermissionGuard)
  transfer(@CurrentUser() user: AuthUser, @Body() dto: TransferStockDto) {
    return this.inventory.transferStock(user, dto);
  }

  @Get('low-stock')
  @RequirePermissions('inventory.view')
  @UseGuards(PermissionGuard)
  lowStock(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
  ) {
    return this.inventory.lowStockReport(user, { orgId, siteId });
  }

  @Get('batches')
  @RequirePermissions('inventory.view')
  @UseGuards(PermissionGuard)
  batches(
    @CurrentUser() user: AuthUser,
    @Query('productId') productId: string,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
  ) {
    return this.inventory.batchStock(user, { orgId, productId, siteId });
  }

  @Get('expiry')
  @RequirePermissions('inventory.view')
  @UseGuards(PermissionGuard)
  expiry(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
    @Query('withinDays') withinDays?: string,
  ) {
    return this.inventory.expiryReport(user, {
      orgId,
      siteId,
      withinDays: withinDays ? Number(withinDays) : undefined,
    });
  }

  @Get('fefo')
  @RequirePermissions('inventory.view')
  @UseGuards(PermissionGuard)
  fefo(
    @CurrentUser() user: AuthUser,
    @Query('productId') productId: string,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
  ) {
    return this.inventory.fefoSuggestion(user, { orgId, productId, siteId });
  }

  @Post('cycle-count')
  @RequirePermissions('inventory.adjust')
  @UseGuards(PermissionGuard)
  cycleCount(@CurrentUser() user: AuthUser, @Body() dto: CycleCountDto) {
    return this.inventory.runCycleCount(user, dto);
  }

  @Get('cycle-counts')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('inventory.view')
  @UseGuards(PermissionGuard)
  listCycleCounts(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('siteId') siteId?: string,
  ) {
    return this.inventory.listCycleCounts(user, { orgId, siteId });
  }
}
