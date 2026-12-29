import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { badRequest, invalidState, insufficientStock, noReleasedBom, unprocessable } from '../common/errors';
import { numField, round2, toDecimal, toNumber } from '../common/numerics';
import { availableQty, stockOnHand, totalReserved } from '../common/stock';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import { EventsService } from '../events/events.service';
import type {
  AdjustStockDto,
  CycleCountDto,
  IssueStockDto,
  ReceiveStockDto,
  ReserveStockDto,
  TransferStockDto,
} from './dto/inventory.dto';

interface DecimalLike {
  toNumber(): number;
}

function decimalView<T extends object>(row: T & Record<string, unknown>, decimals: string[] = []): T & Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const key of decimals) {
    const value = out[key];
    if (value && typeof (value as DecimalLike).toNumber === 'function') {
      out[key] = toNumber(value as DecimalLike);
    }
  }
  return out as T & Record<string, unknown>;
}

interface MovementInput {
  orgId: string;
  siteId: string;
  warehouseId?: string | null;
  productId: string;
  type: 'IN' | 'OUT';
  qty: number;
  batchNo?: string | null;
  expiryDate?: string | null;
  workOrderId?: string | null;
  reason?: string;
  userId?: string | null;
  refType?: string | null;
  unitCost?: number;
}

/**
 * Inventory ledger (v1 services.js + domain.js port). Stock is only ever
 * changed by posting an immutable StockMovement; there is no quantity-edit
 * path. Every OUT checks available (on-hand minus active reservations)
 * before writing, and balanceAfter is recomputed from the ledger.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  private async postMovement(input: MovementInput) {
    const qty = numField(input.qty, 'qty', { positive: true });
    if (input.type === 'OUT') {
      const avail = await availableQty(this.prisma, input.orgId, input.productId, input.siteId);
      if (qty > avail) {
        throw insufficientStock(
          `Insufficient available stock for ${input.productId}: requested ${qty}, available ${avail}`,
        );
      }
    }
    const created = await this.prisma.stockMovement.create({
      data: {
        orgId: input.orgId,
        siteId: input.siteId,
        warehouseId: input.warehouseId ?? null,
        productId: input.productId,
        type: input.type,
        qty: toDecimal(qty),
        batchNo: input.batchNo ?? null,
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
        workOrderId: input.workOrderId ?? null,
        reason: input.reason ?? '',
        userId: input.userId ?? null,
        refType: input.refType ?? null,
        unitCost: toDecimal(input.unitCost ?? 0),
        balanceAfter: toDecimal(0),
      },
    });
    const balanceAfter = await stockOnHand(this.prisma, input.orgId, input.productId, input.siteId);
    const updated = await this.prisma.stockMovement.update({
      where: { id: created.id },
      data: { balanceAfter: toDecimal(balanceAfter) },
    });
    // The actor is unknown here (internal calls), so emit with a null user;
    // org/site are taken from the movement itself.
    await this.events.emit(null, {
      type: 'stock.movement',
      orgId: input.orgId,
      siteId: input.siteId,
      entityType: 'stockMovement',
      entityId: created.id,
      payload: { productId: input.productId, type: input.type, qty, refType: input.refType ?? null, warehouseId: input.warehouseId ?? null },
    });
    return decimalView(updated, ['qty', 'unitCost', 'balanceAfter']);
  }

  async receiveStock(user: AuthUser, dto: ReceiveStockDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const m = await this.postMovement({
      ...dto,
      type: 'IN',
      userId: user.id,
      refType: dto.refType ?? 'GOODS_RECEIPT',
      reason: dto.reason ?? 'Goods receipt',
    });
    await audit(this.prisma, user, {
      entityType: 'stock_movement',
      entityId: m.id,
      action: 'RECEIVE',
      details: `${m.qty} ${m.productId} into ${m.warehouseId ?? ''}`,
    });
    return m;
  }

  async reserveStock(user: AuthUser, dto: ReserveStockDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const qty = numField(dto.qty, 'qty', { positive: true });
    const avail = await availableQty(this.prisma, dto.orgId, dto.productId, dto.siteId);
    if (qty > avail) {
      throw insufficientStock(`Cannot reserve ${qty}: only ${avail} available`);
    }
    const reservation = await this.prisma.reservation.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        warehouseId: dto.warehouseId ?? null,
        productId: dto.productId,
        qty: toDecimal(qty),
        workOrderId: dto.workOrderId ?? null,
        status: 'ACTIVE',
        reservedBy: user.id,
      },
    });
    await audit(this.prisma, user, {
      entityType: 'reservation',
      entityId: reservation.id,
      action: 'RESERVE',
      details: `${qty} ${dto.productId}`,
    });
    return decimalView(reservation, ['qty']);
  }

  async issueStock(user: AuthUser, dto: IssueStockDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    if (dto.workOrderId) {
      const wo = await this.prisma.workOrder.findUnique({ where: { id: dto.workOrderId } });
      if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
        throw new NotFoundException(`Work order ${dto.workOrderId} not found`);
      }
      if (!['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(wo.status)) {
        throw invalidState(`Cannot issue to work order in ${wo.status} state`);
      }
    }
    const comp = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!comp || !canViewRecord(user, comp.orgId, comp.siteId)) {
      throw new NotFoundException(`Product ${dto.productId} not found`);
    }
    const m = await this.postMovement({
      ...dto,
      type: 'OUT',
      userId: user.id,
      refType: 'MATERIAL_ISSUE',
      reason: dto.reason ?? 'Material issue',
      unitCost: dto.unitCost ?? toNumber(comp.unitCost),
    });
    // Consume ACTIVE reservations oldest-first for this product/site.
    const reservations = await this.prisma.reservation.findMany({
      where: {
        orgId: dto.orgId,
        productId: dto.productId,
        status: 'ACTIVE',
        ...(dto.siteId ? { siteId: dto.siteId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    let remaining = toNumber(m.qty);
    for (const r of reservations) {
      if (remaining <= 0) break;
      const use = Math.min(toNumber(r.qty), remaining);
      remaining = round2(remaining - use);
      const newQty = round2(toNumber(r.qty) - use);
      await this.prisma.reservation.update({
        where: { id: r.id },
        data: {
          qty: toDecimal(newQty),
          ...(newQty === 0 ? { status: 'CONSUMED' as const } : {}),
        },
      });
    }
    await audit(this.prisma, user, {
      entityType: 'stock_movement',
      entityId: m.id,
      action: 'ISSUE',
      details: `${m.qty} ${dto.productId}`,
    });
    return m;
  }

  async adjustStock(user: AuthUser, dto: AdjustStockDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    if (!dto.reason) throw badRequest('Stock adjustment requires a reason');
    const delta = numField(dto.delta, 'delta');
    if (delta === 0) throw badRequest('Stock adjustment delta must be non-zero');
    const m = await this.postMovement({
      ...dto,
      type: delta > 0 ? 'IN' : 'OUT',
      qty: Math.abs(delta),
      userId: user.id,
      refType: 'STOCK_ADJUSTMENT',
      reason: dto.reason,
    });
    await audit(this.prisma, user, {
      entityType: 'stock_movement',
      entityId: m.id,
      action: 'ADJUST',
      details: dto.reason,
    });
    return m;
  }

  async transferStock(user: AuthUser, dto: TransferStockDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const out = await this.postMovement({
      ...dto,
      type: 'OUT',
      userId: user.id,
      refType: 'TRANSFER_OUT',
      reason: dto.reason ?? 'Transfer out',
    });
    const inn = await this.postMovement({
      ...dto,
      type: 'IN',
      warehouseId: dto.toWarehouseId,
      userId: user.id,
      refType: 'TRANSFER_IN',
      reason: dto.reason ?? 'Transfer in',
    });
    return { out, inn };
  }

  async stockPosition(user: AuthUser, query: { orgId?: string; siteId?: string; productId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    let products;
    if (query.productId) {
      const p = await this.prisma.product.findUnique({ where: { id: query.productId } });
      if (!p || !canViewRecord(user, p.orgId, p.siteId)) {
        throw new NotFoundException(`Product ${query.productId} not found`);
      }
      products = [p];
    } else {
      products = await this.prisma.product.findMany({
        where: { orgId, type: { in: ['RAW', 'SEMI'] } },
      });
    }
    const rows: Array<{ productId: string; code: string; name: string; uom: string; onHand: number; reserved: number; available: number }> = [];
    for (const p of products) {
      rows.push({
        productId: p.id,
        code: p.code,
        name: p.name,
        uom: p.uom,
        onHand: await stockOnHand(this.prisma, orgId, p.id, query.siteId ?? null),
        reserved: await totalReserved(this.prisma, orgId, p.id, query.siteId ?? null),
        available: await availableQty(this.prisma, orgId, p.id, query.siteId ?? null),
      });
    }
    return rows;
  }

  async listMovements(user: AuthUser, query: { orgId?: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const rows = await this.prisma.stockMovement.findMany({
      where: { orgId, ...(query.siteId ? { siteId: query.siteId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows
      .filter((m) => canViewRecord(user, m.orgId, m.siteId))
      .map((m) => decimalView(m, ['qty', 'unitCost', 'balanceAfter']));
  }

  async lowStockReport(user: AuthUser, query: { orgId?: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const products = await this.prisma.product.findMany({ where: { orgId, status: 'ACTIVE' } });
    const rows: Array<{ productId: string; code: string; name: string; siteId: string | null; onHand: number; reserved: number; available: number; reorderPoint: number; minStock: number; maxStock: number; shortage: number }> = [];
    for (const p of products) {
      const onHand = await stockOnHand(this.prisma, orgId, p.id, query.siteId ?? null);
      const avail = await availableQty(this.prisma, orgId, p.id, query.siteId ?? null);
      const threshold = Math.max(toNumber(p.reorderPoint), toNumber(p.minStock));
      if (threshold > 0 && avail <= threshold) {
        rows.push({
          productId: p.id,
          code: p.code,
          name: p.name,
          siteId: query.siteId ?? null,
          onHand,
          reserved: await totalReserved(this.prisma, orgId, p.id, query.siteId ?? null),
          available: avail,
          reorderPoint: toNumber(p.reorderPoint),
          minStock: toNumber(p.minStock),
          maxStock: toNumber(p.maxStock),
          shortage: round2(threshold - avail),
        });
      }
    }
    return rows.sort((a, b) => b.shortage - a.shortage);
  }

  async batchStock(user: AuthUser, query: { orgId?: string; productId: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const product = await this.prisma.product.findUnique({ where: { id: query.productId } });
    if (!product || !canViewRecord(user, product.orgId, product.siteId)) {
      throw new NotFoundException(`Product ${query.productId} not found`);
    }
    const movements = await this.prisma.stockMovement.findMany({
      where: { orgId, productId: query.productId, ...(query.siteId ? { siteId: query.siteId } : {}) },
    });
    const byBatch = new Map<string, { batchNo: string; qty: number; movements: number }>();
    for (const m of movements) {
      const key = m.batchNo ?? '(unbatches)';
      const cur = byBatch.get(key) ?? { batchNo: key, qty: 0, movements: 0 };
      cur.qty = round2(cur.qty + (m.type === 'IN' ? toNumber(m.qty) : -toNumber(m.qty)));
      cur.movements += 1;
      byBatch.set(key, cur);
    }
    return [...byBatch.values()]
      .filter((b) => b.qty !== 0)
      .sort((a, b) => a.batchNo.localeCompare(b.batchNo));
  }

  async expiryReport(user: AuthUser, query: { orgId?: string; siteId?: string; withinDays?: number }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const movements = await this.prisma.stockMovement.findMany({
      where: { orgId, type: 'IN', expiryDate: { not: null }, ...(query.siteId ? { siteId: query.siteId } : {}) },
      orderBy: { expiryDate: 'asc' },
    });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const cutoff = new Date(today.getTime() + (query.withinDays ?? 30) * 864e5);
    const rows: Array<{ productId: string; batchNo: string; expiryDate: string | null; expired: boolean; expiresWithin: boolean; warehouseId: string | null }> = [];
    for (const m of movements) {
      const remaining = await stockOnHand(this.prisma, orgId, m.productId, query.siteId ?? null);
      if (remaining > 0) {
        rows.push({
          productId: m.productId,
          batchNo: m.batchNo ?? '(unbatches)',
          expiryDate: m.expiryDate ? m.expiryDate.toISOString().slice(0, 10) : null,
          expired: m.expiryDate ? m.expiryDate < today : false,
          expiresWithin: m.expiryDate ? m.expiryDate <= cutoff : false,
          warehouseId: m.warehouseId ?? null,
        });
      }
    }
    return rows.sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)));
  }

  async fefoSuggestion(user: AuthUser, query: { orgId?: string; productId: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const movements = await this.prisma.stockMovement.findMany({
      where: { orgId, productId: query.productId, ...(query.siteId ? { siteId: query.siteId } : {}) },
    });
    const byBatch = new Map<string, { batchNo: string; qty: number; expiryDate: string | null }>();
    for (const m of movements) {
      const key = m.batchNo ?? '(unbatches)';
      const cur = byBatch.get(key) ?? { batchNo: key, qty: 0, expiryDate: null };
      cur.qty = round2(cur.qty + (m.type === 'IN' ? toNumber(m.qty) : -toNumber(m.qty)));
      if (m.expiryDate && (!cur.expiryDate || m.expiryDate.toISOString() < cur.expiryDate)) {
        cur.expiryDate = m.expiryDate.toISOString();
      }
      byBatch.set(key, cur);
    }
    return [...byBatch.values()]
      .filter((b) => b.qty > 0)
      .sort(
        (a, b) =>
          (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999') ||
          a.batchNo.localeCompare(b.batchNo),
      );
  }

  async runCycleCount(user: AuthUser, dto: CycleCountDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const counted = numField(dto.countedQty, 'countedQty', { min: 0 });
    const expected = await stockOnHand(this.prisma, dto.orgId, dto.productId, dto.siteId);
    const variance = round2(counted - expected);
    const count = await this.prisma.cycleCount.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        warehouseId: dto.warehouseId ?? null,
        productId: dto.productId,
        expectedQty: toDecimal(expected),
        countedQty: toDecimal(counted),
        variance: toDecimal(variance),
        status: variance === 0 ? 'MATCHED' : 'VARIANCE',
        countedBy: user.id,
      },
    });
    // A non-zero variance is corrected through the ledger, never by editing stock.
    if (variance !== 0) {
      await this.adjustStock(user, {
        orgId: dto.orgId,
        siteId: dto.siteId,
        warehouseId: dto.warehouseId,
        productId: dto.productId,
        delta: variance,
        reason: `Cycle count variance for ${dto.productId}`,
      });
    }
    await audit(this.prisma, user, {
      entityType: 'cycle_count',
      entityId: count.id,
      action: 'COUNT',
      details: `expected ${expected}, counted ${counted}, variance ${variance}`,
    });
    return decimalView(count, ['expectedQty', 'countedQty', 'variance']);
  }

  async listCycleCounts(user: AuthUser, query: { orgId?: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const rows = await this.prisma.cycleCount.findMany({
      where: { orgId, ...(query.siteId ? { siteId: query.siteId } : {}) },
      orderBy: { createdAt: 'desc' },
    });
    return rows
      .filter((c) => canViewRecord(user, c.orgId, c.siteId))
      .map((c) => decimalView(c, ['expectedQty', 'countedQty', 'variance']));
  }

  // Shared by the work-orders module: explode a released BOM multi-level.
  // Kept here so inventory-adjacent stock reads stay in one place; the
  // planning service keeps its own copy for MRP.
  async explodeBom(bomHeaderId: string, parentQty: number, seen: Set<string> = new Set()) {
    const header = await this.prisma.bomHeader.findUnique({ where: { id: bomHeaderId } });
    if (!header) throw noReleasedBom(`BOM ${bomHeaderId} not found`);
    const items = await this.prisma.bomItem.findMany({ where: { bomHeaderId } });
    const out: Array<{ componentId: string; componentCode: string; requiredQty: number; level: number }> = [];
    for (const item of items) {
      const required = round2(toNumber(item.qtyPerParent) * (1 + toNumber(item.scrapPct) / 100) * parentQty);
      out.push({ componentId: item.componentId, componentCode: item.componentCode, requiredQty: required, level: 1 });
      const child = await this.prisma.bomHeader.findFirst({
        where: { parentProductId: item.componentId, status: 'RELEASED' },
      });
      if (child && !seen.has(child.id)) {
        seen.add(child.id);
        for (const sub of await this.explodeBom(child.id, required, seen)) {
          out.push({ ...sub, level: sub.level + 1 });
        }
      }
    }
    return out;
  }

  // Shared by work-orders release gate: throw 422 naming the short components.
  async assertReleaseStock(orgId: string, siteId: string, bomHeaderId: string, quantity: number): Promise<void> {
    const reqs = await this.explodeBom(bomHeaderId, quantity);
    const shortages: Array<{ componentId: string; required: number; available: number }> = [];
    for (const r of reqs) {
      const available = await availableQty(this.prisma, orgId, r.componentId, siteId);
      if (r.requiredQty > available) {
        shortages.push({ componentId: r.componentId, required: r.requiredQty, available });
      }
    }
    if (shortages.length) {
      throw unprocessable(
        `Cannot release: material shortages for ${shortages.map((s) => s.componentId).join(', ')}`,
      );
    }
  }
}
