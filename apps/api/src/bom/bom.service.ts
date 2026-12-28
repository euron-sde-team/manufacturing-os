import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { badRequest, invalidState, unprocessable } from '../common/errors';
import { numField, toDecimal, toNumber } from '../common/numerics';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import type { CreateBomDto, UpdateBomItemDto } from './dto/bom.dto';

interface DecimalLike {
  toNumber(): number;
}

function itemView<T extends object>(row: T & Record<string, unknown>, decimals: string[] = []): T & Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const key of decimals) {
    const value = out[key];
    if (value && typeof (value as DecimalLike).toNumber === 'function') {
      out[key] = toNumber(value as DecimalLike);
    }
  }
  return out as T & Record<string, unknown>;
}

@Injectable()
export class BomService {
  constructor(private readonly prisma: PrismaService) {}

  // Mirrors domain.js assertBomEditable: a released BOM is immutable,
  // an obsolete one is closed. Only DRAFT BOMs may be edited or released.
  private assertEditable(header: { status: string }) {
    if (header.status === 'RELEASED') {
      throw invalidState('BOM is released and immutable');
    }
    if (header.status === 'OBSOLETE') {
      throw invalidState('BOM is obsolete');
    }
  }

  async list(user: AuthUser, query: { orgId?: string; siteId?: string; parentProductId?: string; status?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    const rows = await this.prisma.bomHeader.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.parentProductId ? { parentProductId: query.parentProductId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
      },
      orderBy: [{ code: 'asc' }, { revision: 'asc' }],
    });
    return rows.filter((b) => canViewRecord(user, b.orgId, b.siteId));
  }

  async getById(user: AuthUser, id: string) {
    const header = await this.prisma.bomHeader.findUnique({ where: { id } });
    if (!header || !canViewRecord(user, header.orgId, header.siteId)) {
      throw new NotFoundException(`BOM ${id} not found`);
    }
    const items = await this.prisma.bomItem.findMany({
      where: { bomHeaderId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...header,
      items: items.map((item) => itemView(item, ['qtyPerParent', 'scrapPct'])),
    };
  }

  async create(user: AuthUser, dto: CreateBomDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const parent = await this.prisma.product.findUnique({ where: { id: dto.parentProductId } });
    if (!parent || !canViewRecord(user, parent.orgId, parent.siteId)) {
      throw new NotFoundException(`Parent product ${dto.parentProductId} not found`);
    }
    const created = await this.prisma.bomHeader.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        parentProductId: dto.parentProductId,
        code: dto.code,
        revision: dto.revision,
        status: 'DRAFT',
        effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : null,
      },
    });
    if (dto.items?.length) {
      for (const item of dto.items) {
        await this.addItem(user, created.id, {
          componentId: item.componentId,
          qtyPerParent: numField(item.qtyPerParent, 'qtyPerParent', { positive: true }),
          scrapPct: numField(item.scrapPct ?? 0, 'scrapPct', { min: 0 }),
        });
      }
    }
    return this.getById(user, created.id);
  }

  async release(user: AuthUser, id: string) {
    const header = await this.prisma.bomHeader.findUnique({ where: { id } });
    if (!header || !canViewRecord(user, header.orgId, header.siteId)) {
      throw new NotFoundException(`BOM ${id} not found`);
    }
    requireOrg(user, header.orgId);
    requireSite(user, header.siteId);
    this.assertEditable(header);
    if (header.status !== 'DRAFT') {
      throw invalidState(`BOM must be DRAFT to release, currently ${header.status}`);
    }
    const items = await this.prisma.bomItem.count({ where: { bomHeaderId: id } });
    if (items === 0) {
      throw unprocessable('Cannot release a BOM with no components');
    }
    const updated = await this.prisma.bomHeader.update({
      where: { id },
      data: { status: 'RELEASED' },
    });
    await audit(this.prisma, user, {
      orgId: header.orgId,
      siteId: header.siteId,
      entityType: 'bom',
      entityId: id,
      action: 'RELEASE',
      fromStatus: 'DRAFT',
      toStatus: 'RELEASED',
    });
    return updated;
  }

  async obsolete(user: AuthUser, id: string) {
    const header = await this.prisma.bomHeader.findUnique({ where: { id } });
    if (!header || !canViewRecord(user, header.orgId, header.siteId)) {
      throw new NotFoundException(`BOM ${id} not found`);
    }
    requireOrg(user, header.orgId);
    requireSite(user, header.siteId);
    if (header.status !== 'RELEASED') {
      throw invalidState(`Only a RELEASED BOM can be made OBSOLETE, currently ${header.status}`);
    }
    const updated = await this.prisma.bomHeader.update({
      where: { id },
      data: { status: 'OBSOLETE' },
    });
    await audit(this.prisma, user, {
      orgId: header.orgId,
      siteId: header.siteId,
      entityType: 'bom',
      entityId: id,
      action: 'OBSOLETE',
      fromStatus: 'RELEASED',
      toStatus: 'OBSOLETE',
    });
    return updated;
  }

  private async loadEditableHeader(user: AuthUser, bomHeaderId: string) {
    const header = await this.prisma.bomHeader.findUnique({ where: { id: bomHeaderId } });
    if (!header || !canViewRecord(user, header.orgId, header.siteId)) {
      throw new NotFoundException(`BOM ${bomHeaderId} not found`);
    }
    requireOrg(user, header.orgId);
    requireSite(user, header.siteId);
    this.assertEditable(header);
    return header;
  }

  async addItem(
    user: AuthUser,
    bomHeaderId: string,
    dto: { componentId: string; qtyPerParent: number; scrapPct?: number },
  ) {
    const header = await this.loadEditableHeader(user, bomHeaderId);
    const component = await this.prisma.product.findUnique({ where: { id: dto.componentId } });
    if (!component || component.orgId !== header.orgId) {
      throw new NotFoundException(`Component product ${dto.componentId} not found`);
    }
    if (component.id === header.parentProductId) {
      throw badRequest('A BOM component cannot be its own parent');
    }
    const existing = await this.prisma.bomItem.findFirst({
      where: { bomHeaderId, componentId: dto.componentId },
    });
    if (existing) {
      throw badRequest(`Component ${component.code} already exists on this BOM`);
    }
    const created = await this.prisma.bomItem.create({
      data: {
        orgId: header.orgId,
        bomHeaderId,
        componentId: dto.componentId,
        componentCode: component.code,
        qtyPerParent: toDecimal(numField(dto.qtyPerParent, 'qtyPerParent', { positive: true })),
        scrapPct: toDecimal(numField(dto.scrapPct ?? 0, 'scrapPct', { min: 0 })),
      },
    });
    return itemView(created, ['qtyPerParent', 'scrapPct']);
  }

  async updateItem(user: AuthUser, bomHeaderId: string, itemId: string, dto: UpdateBomItemDto) {
    const header = await this.loadEditableHeader(user, bomHeaderId);
    const item = await this.prisma.bomItem.findUnique({ where: { id: itemId } });
    if (!item || item.bomHeaderId !== bomHeaderId || item.orgId !== header.orgId) {
      throw new NotFoundException(`BOM item ${itemId} not found`);
    }
    const updated = await this.prisma.bomItem.update({
      where: { id: itemId },
      data: {
        ...(dto.qtyPerParent !== undefined
          ? { qtyPerParent: toDecimal(numField(dto.qtyPerParent, 'qtyPerParent', { positive: true })) }
          : {}),
        ...(dto.scrapPct !== undefined
          ? { scrapPct: toDecimal(numField(dto.scrapPct, 'scrapPct', { min: 0 })) }
          : {}),
      },
    });
    return itemView(updated, ['qtyPerParent', 'scrapPct']);
  }

  async removeItem(user: AuthUser, bomHeaderId: string, itemId: string) {
    const header = await this.loadEditableHeader(user, bomHeaderId);
    const item = await this.prisma.bomItem.findUnique({ where: { id: itemId } });
    if (!item || item.bomHeaderId !== bomHeaderId || item.orgId !== header.orgId) {
      throw new NotFoundException(`BOM item ${itemId} not found`);
    }
    await this.prisma.bomItem.delete({ where: { id: itemId } });
    return { ok: true };
  }

  // Domain.js explodeBom: net required qty per component with scrap
  // allowance. Used by MRP and (later) work-order material reservation.
  async explode(user: AuthUser, bomHeaderId: string, quantity: number): Promise<Array<{ componentId: string; componentCode: string; requiredQty: number; qtyPerParent: number; scrapPct: number }>> {
    const qty = numField(quantity, 'quantity', { positive: true });
    const header = await this.prisma.bomHeader.findUnique({ where: { id: bomHeaderId } });
    if (!header || !canViewRecord(user, header.orgId, header.siteId)) {
      throw new NotFoundException(`BOM ${bomHeaderId} not found`);
    }
    const items = await this.prisma.bomItem.findMany({ where: { bomHeaderId } });
    return items.map((item) => ({
      componentId: item.componentId,
      componentCode: item.componentCode,
      qtyPerParent: toNumber(item.qtyPerParent),
      scrapPct: toNumber(item.scrapPct),
      requiredQty: Math.round(toNumber(item.qtyPerParent) * qty * (1 + toNumber(item.scrapPct) / 100) * 100) / 100,
    }));
  }
}
