import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { badRequest, duplicateCode } from '../common/errors';
import { numField, toDecimal, toNumber } from '../common/numerics';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import type { CreateProductDto } from './dto/create-product.dto';

export interface ProductView {
  id: string;
  orgId: string;
  siteId: string | null;
  code: string;
  name: string;
  type: string;
  uom: string;
  category: string;
  status: string;
  unitCost: number;
  minStock: number;
  maxStock: number;
  reorderPoint: number;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

function toView(p: {
  id: string;
  orgId: string;
  siteId: string | null;
  code: string;
  name: string;
  type: ProductView['type'];
  uom: string;
  category: string;
  status: string;
  unitCost: { toNumber(): number };
  minStock: { toNumber(): number };
  maxStock: { toNumber(): number };
  reorderPoint: { toNumber(): number };
  description: string;
  createdAt: Date;
  updatedAt: Date;
}): ProductView {
  return {
    ...p,
    unitCost: toNumber(p.unitCost),
    minStock: toNumber(p.minStock),
    maxStock: toNumber(p.maxStock),
    reorderPoint: toNumber(p.reorderPoint),
  };
}

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthUser, query: { orgId?: string; type?: string; siteId?: string }): Promise<ProductView[]> {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.type && !['RAW', 'SEMI', 'FINISHED', 'SERVICE'].includes(query.type)) {
      throw badRequest(`Invalid product type: ${query.type}`);
    }
    const rows = await this.prisma.product.findMany({
      where: {
        orgId,
        ...(query.type ? { type: query.type as never } : {}),
        ...(query.siteId ? { siteId: query.siteId } : {}),
      },
      orderBy: { code: 'asc' },
    });
    return rows
      .filter((p) => canViewRecord(user, p.orgId, p.siteId))
      .map(toView);
  }

  async getById(user: AuthUser, id: string): Promise<ProductView> {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundException(`Product ${id} not found`);
    if (!canViewRecord(user, product.orgId, product.siteId)) {
      throw new NotFoundException(`Product ${id} not found`);
    }
    return toView(product);
  }

  async create(user: AuthUser, dto: CreateProductDto): Promise<ProductView> {
    requireOrg(user, dto.orgId);
    if (dto.siteId) requireSite(user, dto.siteId);
    const existing = await this.prisma.product.findUnique({
      where: { orgId_code: { orgId: dto.orgId, code: dto.code } },
    });
    if (existing) throw duplicateCode(`Product code ${dto.code} already exists`);
    const created = await this.prisma.product.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId ?? null,
        code: dto.code,
        name: dto.name,
        type: dto.type ?? 'FINISHED',
        uom: dto.uom ?? 'pcs',
        category: dto.category ?? 'General',
        status: 'ACTIVE',
        unitCost: toDecimal(numField(dto.unitCost ?? 0, 'unitCost', { min: 0 })),
        minStock: toDecimal(numField(dto.minStock ?? 0, 'minStock', { min: 0 })),
        maxStock: toDecimal(numField(dto.maxStock ?? 0, 'maxStock', { min: 0 })),
        reorderPoint: toDecimal(numField(dto.reorderPoint ?? dto.minStock ?? 0, 'reorderPoint', { min: 0 })),
        description: dto.description ?? '',
      },
    });
    return toView(created);
  }
}
