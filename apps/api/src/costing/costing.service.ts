import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, CostSheetType } from '@prisma/client';
import { ROLES } from '@mos/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { invalidState } from '../common/errors';
import { round2, toDecimal, toNumber } from '../common/numerics';
import { canViewRecord, resolveListOrg } from '../common/scope.helpers';

const COST_DECIMALS = [
  'material',
  'labor',
  'machine',
  'overhead',
  'total',
  'unitCost',
  'laborHours',
  'machineHours',
  'scrapQty',
  'goodQty',
] as const;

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

interface CostBreakdown {
  material: number;
  labor: number;
  machine: number;
  overhead: number;
  total: number;
  unitCost: number;
  laborHours: number;
  machineHours: number;
  scrapQty: number;
  goodQty: number;
}

function overheadOn(material: number, labor: number, machine: number) {
  return round2((material + labor + machine) * 0.1);
}

function finalize(components: Omit<CostBreakdown, 'overhead' | 'total' | 'unitCost'> & { material: number; labor: number; machine: number }) {
  const overhead = overheadOn(components.material, components.labor, components.machine);
  const total = round2(components.material + components.labor + components.machine + overhead);
  return {
    ...components,
    overhead,
    total,
    unitCost: components.goodQty ? round2(total / components.goodQty) : 0,
  };
}

/**
 * Costing (v1 domain.js/services.js port). Estimates use released BOM unit
 * costs with scrap allowance plus routing labor/machine rates, with 10%
 * overhead. Actuals use recorded OUT movements at their unit cost and
 * production reports at standard rates (labor ₹500/hr, machine ₹300/hr).
 * Only COST_ACCOUNTANT and ORG_ADMIN may approve a sheet, and only once.
 */
@Injectable()
export class CostingService {
  constructor(private readonly prisma: PrismaService) {}

  async estimateWorkOrderCost(user: AuthUser, woId: string) {
    const wo = await this.prisma.workOrder.findUnique({ where: { id: woId } });
    if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
      throw new NotFoundException(`Work order ${woId} not found`);
    }
    const estimate = await this.estimateCost(wo.productId, toNumber(wo.quantity));
    const sheet = await this.prisma.costSheet.create({
      data: {
        orgId: wo.orgId,
        siteId: wo.siteId,
        workOrderId: wo.id,
        type: 'ESTIMATE' as CostSheetType,
        status: 'DRAFT',
        ...this.decimalData(estimate),
        calculatedBy: user.id,
      },
    });
    await audit(this.prisma, user, {
      entityType: 'cost_sheet',
      entityId: sheet.id,
      action: 'ESTIMATE',
      details: `total ${estimate.total}`,
    });
    return decimalView(sheet, [...COST_DECIMALS]);
  }

  async calculateWorkOrderCost(user: AuthUser, woId: string) {
    const wo = await this.prisma.workOrder.findUnique({ where: { id: woId } });
    if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
      throw new NotFoundException(`Work order ${woId} not found`);
    }
    const estimate = await this.prisma.costSheet.findFirst({
      where: { workOrderId: woId, type: 'ESTIMATE' },
      orderBy: { createdAt: 'desc' },
    });
    const actual = await this.calculateActualCost(wo.id);
    const variance = estimate
      ? {
          material: round2(actual.material - toNumber(estimate.material)),
          labor: round2(actual.labor - toNumber(estimate.labor)),
          machine: round2(actual.machine - toNumber(estimate.machine)),
          overhead: round2(actual.overhead - toNumber(estimate.overhead)),
          total: round2(actual.total - toNumber(estimate.total)),
        }
      : null;
    const sheet = await this.prisma.costSheet.create({
      data: {
        orgId: wo.orgId,
        siteId: wo.siteId,
        workOrderId: wo.id,
        type: 'ACTUAL' as CostSheetType,
        status: 'DRAFT',
        ...this.decimalData(actual),
        variance: variance ? JSON.parse(JSON.stringify(variance)) : Prisma.JsonNull,
        calculatedBy: user.id,
      },
    });
    await audit(this.prisma, user, {
      entityType: 'cost_sheet',
      entityId: sheet.id,
      action: 'CALCULATE',
      details: `total ${actual.total}`,
    });
    return decimalView(sheet, [...COST_DECIMALS]);
  }

  async approveCost(user: AuthUser, costSheetId: string) {
    const sheet = await this.prisma.costSheet.findUnique({ where: { id: costSheetId } });
    if (!sheet || !canViewRecord(user, sheet.orgId, sheet.siteId)) {
      throw new NotFoundException(`Cost sheet ${costSheetId} not found`);
    }
    if (sheet.approvedBy) throw invalidState('Cost sheet is already approved');
    if (user.role !== ROLES.COST_ACCOUNTANT && user.role !== ROLES.ORG_ADMIN) {
      throw new ForbiddenException('Only a cost accountant or org admin can approve costs');
    }
    const updated = await this.prisma.costSheet.update({
      where: { id: costSheetId },
      data: { approvedBy: user.id, approvedAt: new Date(), status: 'APPROVED' },
    });
    await audit(this.prisma, user, {
      entityType: 'cost_sheet',
      entityId: costSheetId,
      action: 'APPROVE',
      details: `${sheet.type} ${toNumber(sheet.total)}`,
    });
    return decimalView(updated, [...COST_DECIMALS]);
  }

  async listCostSheets(user: AuthUser, query: { orgId?: string; siteId?: string; workOrderId?: string; type?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    const rows = await this.prisma.costSheet.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.workOrderId ? { workOrderId: query.workOrderId } : {}),
        ...(query.type ? { type: query.type as CostSheetType } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows
      .filter((s) => canViewRecord(user, s.orgId, s.siteId))
      .map((s) => decimalView(s, [...COST_DECIMALS]));
  }

  private decimalData(c: CostBreakdown) {
    return {
      material: toDecimal(c.material),
      labor: toDecimal(c.labor),
      machine: toDecimal(c.machine),
      overhead: toDecimal(c.overhead),
      total: toDecimal(c.total),
      unitCost: toDecimal(c.unitCost),
      laborHours: toDecimal(c.laborHours),
      machineHours: toDecimal(c.machineHours),
      scrapQty: toDecimal(c.scrapQty),
      goodQty: toDecimal(c.goodQty),
    };
  }

  private async estimateCost(productId: string, quantity: number): Promise<CostBreakdown> {
    const bom = await this.prisma.bomHeader.findFirst({
      where: { parentProductId: productId, status: 'RELEASED' },
      orderBy: { createdAt: 'desc' },
    });
    const routing = await this.prisma.routing.findFirst({
      where: { productId, status: 'RELEASED' },
      orderBy: { createdAt: 'desc' },
    });
    let material = 0;
    if (bom) {
      const items = await this.prisma.bomItem.findMany({ where: { bomHeaderId: bom.id } });
      for (const item of items) {
        const comp = await this.prisma.product.findUnique({ where: { id: item.componentId } });
        material +=
          (comp ? toNumber(comp.unitCost) : 0) *
          toNumber(item.qtyPerParent) *
          (1 + toNumber(item.scrapPct) / 100) *
          quantity;
      }
    }
    let labor = 0;
    let machine = 0;
    if (routing) {
      const ops = await this.prisma.routingOperation.findMany({ where: { routingId: routing.id } });
      for (const op of ops) {
        const hours = (toNumber(op.cycleMinutes) * quantity + toNumber(op.setupMinutes)) / 60;
        labor += toNumber(op.laborRatePerHour) * hours;
        machine += toNumber(op.machineRatePerHour) * hours;
      }
    }
    return finalize({
      material: round2(material),
      labor: round2(labor),
      machine: round2(machine),
      laborHours: 0,
      machineHours: 0,
      scrapQty: 0,
      goodQty: quantity,
    });
  }

  private async calculateActualCost(workOrderId: string): Promise<CostBreakdown> {
    const issues = await this.prisma.stockMovement.findMany({
      where: { workOrderId, type: 'OUT' },
    });
    const material = round2(
      issues.reduce((s, m) => s + toNumber(m.qty) * toNumber(m.unitCost), 0),
    );
    const reports = await this.prisma.productionReport.findMany({ where: { workOrderId } });
    const laborHours = round2(reports.reduce((s, r) => s + toNumber(r.laborHours), 0));
    const machineHours = round2(reports.reduce((s, r) => s + toNumber(r.machineHours), 0));
    const labor = round2(laborHours * 500); // standard ₹500/hr labour rate
    const machine = round2(machineHours * 300); // standard ₹300/hr machine rate
    const scrapQty = round2(reports.reduce((s, r) => s + toNumber(r.scrapQty), 0));
    const goodQty = round2(reports.reduce((s, r) => s + toNumber(r.goodQty), 0));
    return finalize({ material, labor, machine, laborHours, machineHours, scrapQty, goodQty });
  }
}
