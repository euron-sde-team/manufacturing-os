import { Controller, Get, Post, Body, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, PermissionGuard, RequirePermissions } from '../auth/guards';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';

@Controller('products')
@UseGuards(AuthGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  list(
    @CurrentUser() user: AuthUser,
    @Query('orgId') orgId?: string,
    @Query('type') type?: string,
    @Query('siteId') siteId?: string,
  ) {
    return this.products.list(user, { orgId, type, siteId });
  }

  @Get(':id')
  @RequirePermissions('master.view')
  @UseGuards(PermissionGuard)
  getById(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.products.getById(user, id);
  }

  @Post()
  @RequirePermissions('master.manage')
  @UseGuards(PermissionGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateProductDto) {
    return this.products.create(user, dto);
  }
}
