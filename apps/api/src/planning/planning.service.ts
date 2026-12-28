import { Injectable, NotFoundException } from '@nestjs/common';
import { PLAN_STATUSES, PLAN_TRANSITIONS } from '@mos/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { badRequest, invalidState, noReleasedBom } from '../common/errors';
import { numField, round2, toDecimal, toNumber } from '../common/numerics';
import { availableQty, stockOnHand, totalReserved } from '../common/stock';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import type { CreatePlanDto, RunMrpDto } from './dto/plan.dto';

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

interface ExplodedLine {
  componentId: string;
  componentCode: string;
  requiredQty: number;
  level: number;
}

@Injectable()
export class PlanningService {
  constructor(private readonly prisma: PrismaService) {}

  // Multi-level explosion ported from domain.js explodeBom: child BOMs
  // follow the parent's required qty and cycle protection stops loops.
  private async explodeBom(
    bomHeaderId: string,
    parentQty: number,
    seen: Set<string> = new Set(),
  ): Promise<ExplodedLine[]> {
    const header = await this.prisma.bomHeader.findUnique({ where: { id: bomHeaderId } });
    if (!header) throw new NotFoundException(`BOM ${bomHeaderId} not found`);
    const items = await this.prisma.bomItem.findMany({ where: { bomHeaderId } });
    const out: ExplodedLine[] = [];
    for (const item of items) {
      const required = round2(toNumber(item.qtyPerParent) * (1 + toNumber(item.scrapPct) / 100) * parentQty);
      out.push({
        componentId: item.componentId,
        componentCode: item.componentCode,
        requiredQty: required,
        level: 1,
      });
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

  // Port of domain.js capacityCheck: setup once + cycle x quantity,
  // ceiling against 8h shifts; 14 shifts is the planning window.
  async capacityCheck(routingId: string, quantity: number) {
    const ops = await this.prisma.routingOperation.findMany({
      where: { routingId },
      orderBy: { seq: 'asc' },
    });
    const minutes = ops.reduce(
      (sum, op) => sum + toNumber(op.setupMinutes) + toNumber(op.cycleMinutes) * quantity,
      0,
    );
    const shifts = Math.ceil(minutes / (8 * 60));
    return {
      ok: shifts <= 14,
      minutes: round2(minutes),
      shiftsRequired: shifts,
      reason: shifts <= 14 ? 'Within capacity window' : `Requires ${shifts} shifts, exceeds 14-shift planning window`,
    };
  }

  // Port of domain.js runMrp: explode, aggregate by component, net
  // gross against on-hand minus active reservations, capacity check.
  async runMrp(user: AuthUser, dto: RunMrpDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const quantity = numField(dto.quantity, 'quantity', { positive: true });
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product || product.orgId !== dto.orgId || !canViewRecord(user, product.orgId, product.siteId)) {
      throw new NotFoundException(`Product ${dto.productId} not found`);
    }
    const bom = await this.prisma.bomHeader.findFirst({
      where: { parentProductId: dto.productId, orgId: dto.orgId, status: 'RELEASED' },
    });
    if (!bom) throw noReleasedBom(`No released BOM for product ${product.code}`);
    const routing = await this.prisma.routing.findFirst({
      where: { productId: dto.productId, orgId: dto.orgId, status: 'RELEASED' },
    });
    const exploded = await this.explodeBom(bom.id, quantity);
    const agg = new Map<string, { componentId: string; componentCode: string; requiredQty: number; level: number }>();
    for (const e of exploded) {
      const cur = agg.get(e.componentId) ?? {
        componentId: e.componentId,
        componentCode: e.componentCode,
        requiredQty: 0,
        level: e.level,
      };
      cur.requiredQty = round2(cur.requiredQty + e.requiredQty);
      agg.set(e.componentId, cur);
    }
    const run = await this.prisma.mrpRun.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        productId: dto.productId,
        quantity: toDecimal(quantity),
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        bomHeaderId: bom.id,
        routingId: routing?.id ?? null,
        status: 'COMPLETED',
      },
    });
    const requirements: Array<Record<string, unknown> & { shortage: boolean }> = [];
    for (const a of agg.values()) {
      const onHand = await stockOnHand(this.prisma, dto.orgId, a.componentId);
      const reserved = await totalReserved(this.prisma, dto.orgId, a.componentId);
      const available = round2(Math.max(0, onHand - reserved));
      const net = round2(Math.max(0, a.requiredQty - available));
      const created = await this.prisma.materialRequirement.create({
        data: {
          orgId: dto.orgId,
          siteId: dto.siteId,
          mrpRunId: run.id,
          componentId: a.componentId,
          componentCode: a.componentCode,
          grossQty: toDecimal(a.requiredQty),
          onHand: toDecimal(onHand),
          reserved: toDecimal(reserved),
          available: toDecimal(available),
          netQty: toDecimal(net),
          shortage: net > 0,
          level: a.level,
        },
      });
      requirements.push(
        decimalView(created, ['grossQty', 'onHand', 'reserved', 'available', 'netQty']) as Record<
          string,
          unknown
        > & { shortage: boolean },
      );
    }
    const capacity = routing
      ? await this.capacityCheck(routing.id, quantity)
      : { ok: true, reason: 'No released routing; capacity not checked' };
    return {
      run: decimalView(run, ['quantity']),
      requirements,
      capacity,
      shortages: requirements.filter((r) => r.shortage),
    };
  }

  async createPlan(user: AuthUser, dto: CreatePlanDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const quantity = numField(dto.quantity, 'quantity', { positive: true });
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product || product.orgId !== dto.orgId || !canViewRecord(user, product.orgId, product.siteId)) {
      throw new NotFoundException(`Product ${dto.productId} not found`);
    }
    const plan = await this.prisma.productionPlan.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        productId: dto.productId,
        quantity: toDecimal(quantity),
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        priority: dto.priority ?? 'MEDIUM',
        type: dto.type ?? 'MAKE_TO_STOCK',
        status: 'DRAFT',
      },
    });
    let mrpResult: Awaited<ReturnType<PlanningService['runMrp']>> | undefined;
    if (dto.runMrp !== false) {
      mrpResult = await this.runMrp(user, {
        orgId: dto.orgId,
        siteId: dto.siteId,
        productId: dto.productId,
        quantity,
        dueDate: dto.dueDate,
      });
      await this.prisma.productionPlan.update({
        where: { id: plan.id },
        data: { mrpRunId: mrpResult.run.id, status: 'MRP_RUN' },
      });
    }
    const final = await this.prisma.productionPlan.findUnique({ where: { id: plan.id } });
    return { plan: final ? decimalView(final, ['quantity']) : plan, mrp: mrpResult ?? null };
  }

  async listPlans(user: AuthUser, query: { orgId?: string; siteId?: string; productId?: string; status?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    const rows = await this.prisma.productionPlan.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.filter((p) => canViewRecord(user, p.orgId, p.siteId)).map((p) => decimalView(p, ['quantity']));
  }

  async getPlan(user: AuthUser, id: string) {
    const plan = await this.prisma.productionPlan.findUnique({ where: { id } });
    if (!plan || !canViewRecord(user, plan.orgId, plan.siteId)) {
      throw new NotFoundException(`Production plan ${id} not found`);
    }
    return decimalView(plan, ['quantity']);
  }

  async transitionPlan(user: AuthUser, id: string, to: string) {
    const plan = await this.prisma.productionPlan.findUnique({ where: { id } });
    if (!plan || !canViewRecord(user, plan.orgId, plan.siteId)) {
      throw new NotFoundException(`Production plan ${id} not found`);
    }
    requireOrg(user, plan.orgId);
    requireSite(user, plan.siteId);
    if (!PLAN_STATUSES.includes(to as (typeof PLAN_STATUSES)[number])) {
      throw badRequest(`Invalid plan status: ${to}`, 'INVALID_STATUS');
    }
    if (!(PLAN_TRANSITIONS[plan.status] ?? []).includes(to)) {
      throw invalidState(`Production plan cannot move from ${plan.status} to ${to}`);
    }
    const updated = await this.prisma.productionPlan.update({
      where: { id },
      data: { status: to as never },
    });
    await audit(this.prisma, user, {
      orgId: plan.orgId,
      siteId: plan.siteId,
      entityType: 'production_plan',
      entityId: plan.id,
      action: `TRANSITION_${to}`,
      fromStatus: plan.status,
      toStatus: to,
    });
    return decimalView(updated, ['quantity']);
  }

  async mrpForPlan(user: AuthUser, id: string) {
    const plan = await this.prisma.productionPlan.findUnique({ where: { id } });
    if (!plan || !canViewRecord(user, plan.orgId, plan.siteId)) {
      throw new NotFoundException(`Production plan ${id} not found`);
    }
    requireOrg(user, plan.orgId);
    requireSite(user, plan.siteId);
    const result = await this.runMrp(user, {
      orgId: plan.orgId,
      siteId: plan.siteId,
      productId: plan.productId,
      quantity: toNumber(plan.quantity),
      dueDate: plan.dueDate ? plan.dueDate.toISOString().slice(0, 10) : undefined,
    });
    await this.prisma.productionPlan.update({
      where: { id },
      data: { mrpRunId: result.run.id, status: 'MRP_RUN' },
    });
    return result;
  }

  async getMrpRun(user: AuthUser, id: string) {
    const run = await this.prisma.mrpRun.findUnique({ where: { id } });
    if (!run || !canViewRecord(user, run.orgId, run.siteId)) {
      throw new NotFoundException(`MRP run ${id} not found`);
    }
    const requirements = await this.prisma.materialRequirement.findMany({
      where: { mrpRunId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...decimalView(run, ['quantity']),
      requirements: requirements.map((r) =>
        decimalView(r, ['grossQty', 'onHand', 'reserved', 'available', 'netQty']),
      ),
    };
  }

  // Port of domain.js workCenterUtilization: active work orders' remaining
  // minutes (setup once + cycle x remaining qty) against the window.
  async workCenterUtilization(
    user: AuthUser,
    query: { orgId?: string; siteId?: string; windowMinutes?: number },
  ) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const windowMinutes = query.windowMinutes ?? 3360;
    const wos = await this.prisma.workOrder.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        status: { in: ['RELEASED', 'IN_PROGRESS', 'ON_HOLD'] },
      },
    });
    const byWc = new Map<string, { workCenterId: string; requiredMinutes: number; workOrders: number }>();
    for (const wo of wos) {
      const ops = await this.prisma.workOrderOperation.findMany({
        where: { workOrderId: wo.id },
      });
      for (const op of ops) {
        if (op.status === 'COMPLETED') continue;
        const mins = round2(
          toNumber(op.setupMinutes) +
            toNumber(op.cycleMinutes) * Math.max(0, toNumber(wo.quantity) - toNumber(wo.completedQty)),
        );
        const cur = byWc.get(op.workCenterId ?? 'unassigned') ?? {
          workCenterId: op.workCenterId ?? 'unassigned',
          requiredMinutes: 0,
          workOrders: 0,
        };
        cur.requiredMinutes = round2(cur.requiredMinutes + mins);
        cur.workOrders += 1;
        byWc.set(cur.workCenterId, cur);
      }
    }
    return [...byWc.values()].map((r) => ({
      ...r,
      windowMinutes,
      utilizationPct: windowMinutes ? round2((r.requiredMinutes / windowMinutes) * 100) : 0,
      overloaded: r.requiredMinutes > windowMinutes,
    }));
  }

  async availableFor(user: AuthUser, orgId: string, productId: string, siteId?: string) {
    requireOrg(user, orgId);
    if (siteId) requireSite(user, siteId);
    const onHand = await stockOnHand(this.prisma, orgId, productId, siteId);
    const reserved = await totalReserved(this.prisma, orgId, productId, siteId);
    const available = await availableQty(this.prisma, orgId, productId, siteId);
    return { productId, onHand, reserved, available };
  }
}
