import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, WorkOrderStatus } from '@prisma/client';
import { WO_TRANSITIONS } from '@mos/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { badRequest, invalidState, noReleasedBom, unprocessable } from '../common/errors';
import { numField, round2, toDecimal, toNumber } from '../common/numerics';
import { availableQty } from '../common/stock';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import { InventoryService } from '../inventory/inventory.service';
import { EventsService } from '../events/events.service';
import type {
  CreateWorkOrderDto,
  RecordDowntimeDto,
  ReportProductionDto,
} from './dto/work-order.dto';

const WO_DECIMALS = [
  'quantity',
  'goodQty',
  'rejectedQty',
  'reworkQty',
  'scrapQty',
  'completedQty',
] as const;
const OP_DECIMALS = [
  'setupMinutes',
  'cycleMinutes',
  'goodQty',
  'rejectedQty',
  'reworkQty',
  'scrapQty',
  'laborHours',
  'machineHours',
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

/** Port of v1 computeOee: Availability x Performance x Quality. */
export function computeOee(input: {
  plannedMinutes: number;
  runtimeMinutes: number;
  downtimeMinutes: number;
  idealCycleMinutes: number;
  goodQty: number;
  totalQty: number;
}) {
  const availability =
    input.plannedMinutes > 0
      ? round2(Math.max(0, (input.runtimeMinutes - input.downtimeMinutes) / input.plannedMinutes) * 100)
      : 0;
  const performance =
    input.idealCycleMinutes > 0 && input.runtimeMinutes > 0
      ? round2(Math.min(100, (input.idealCycleMinutes * input.totalQty) / input.runtimeMinutes * 100))
      : 0;
  const quality = input.totalQty > 0 ? round2((input.goodQty / input.totalQty) * 100) : 0;
  const oee = round2((availability / 100) * (performance / 100) * (quality / 100) * 100);
  return { availability, performance, quality, oee };
}

/**
 * Work orders + shop floor (v1 services.js port). Creation pins the released
 * BOM and routing revisions found at create time, so a later revision never
 * changes what an existing work order requires. Release is gated on material
 * availability unless an authorized override is supplied.
 */
@Injectable()
export class WorkOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly events: EventsService,
  ) {}

  async listWorkOrders(
    user: AuthUser,
    query: { orgId?: string; siteId?: string; productId?: string; status?: string },
  ) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const rows = await this.prisma.workOrder.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.status ? { status: query.status as WorkOrderStatus } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows
      .filter((w) => canViewRecord(user, w.orgId, w.siteId))
      .map((w) => decimalView(w, [...WO_DECIMALS]));
  }

  async getWorkOrder(user: AuthUser, id: string) {
    const wo = await this.prisma.workOrder.findUnique({ where: { id } });
    if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
      throw new NotFoundException(`Work order ${id} not found`);
    }
    const operations = await this.prisma.workOrderOperation.findMany({
      where: { workOrderId: wo.id },
      orderBy: { seq: 'asc' },
    });
    return {
      ...decimalView(wo, [...WO_DECIMALS]),
      operations: operations.map((o) => decimalView(o, [...OP_DECIMALS])),
    };
  }

  async createWorkOrder(user: AuthUser, dto: CreateWorkOrderDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product || !canViewRecord(user, product.orgId, product.siteId)) {
      throw new NotFoundException(`Product ${dto.productId} not found`);
    }
    let bom;
    if (dto.bomHeaderId) {
      bom = await this.prisma.bomHeader.findUnique({ where: { id: dto.bomHeaderId } });
      if (bom && bom.status !== 'RELEASED') {
        throw noReleasedBom(`BOM ${bom.code} rev ${bom.revision} is not RELEASED`);
      }
    } else {
      bom = await this.prisma.bomHeader.findFirst({
        where: { parentProductId: product.id, orgId: dto.orgId, status: 'RELEASED' },
        orderBy: { createdAt: 'desc' },
      });
    }
    if (!bom) throw noReleasedBom('Work order requires a released BOM revision');
    let routing;
    if (dto.routingId) {
      routing = await this.prisma.routing.findUnique({ where: { id: dto.routingId } });
      if (routing && routing.status !== 'RELEASED') {
        throw unprocessable(`Routing ${routing.code} rev ${routing.revision} is not RELEASED`);
      }
    } else {
      routing = await this.prisma.routing.findFirst({
        where: { productId: product.id, orgId: dto.orgId, status: 'RELEASED' },
        orderBy: { createdAt: 'desc' },
      });
    }
    if (!routing) {
      throw unprocessable('Work order requires a released routing revision');
    }

    const quantity = numField(dto.quantity, 'quantity', { positive: true });
    // Next WO number: highest existing suffix in the org + 1, starting at 5001.
    const existing = await this.prisma.workOrder.findMany({
      where: { orgId: dto.orgId },
      select: { number: true },
    });
    let maxSuffix = 5000;
    for (const row of existing) {
      const m = /^WO-(\d+)$/.exec(row.number);
      if (m) maxSuffix = Math.max(maxSuffix, Number(m[1]));
    }
    const number = `WO-${maxSuffix + 1}`;

    const wo = await this.prisma.workOrder.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        number,
        productId: product.id,
        productCode: product.code,
        bomHeaderId: bom.id,
        bomRevision: bom.revision,
        routingId: routing.id,
        routingRevision: routing.revision,
        quantity: toDecimal(quantity),
        priority: dto.priority ?? 'MEDIUM',
        status: 'DRAFT',
        startDate: dto.startDate ? new Date(dto.startDate) : null,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        supervisorId: dto.supervisorId ?? null,
      },
    });

    const ops = await this.prisma.routingOperation.findMany({
      where: { routingId: routing.id },
      orderBy: { seq: 'asc' },
    });
    for (const op of ops) {
      await this.prisma.workOrderOperation.create({
        data: {
          orgId: dto.orgId,
          siteId: dto.siteId,
          workOrderId: wo.id,
          seq: op.seq,
          name: op.name,
          workCenterId: op.workCenterId,
          machineId: op.machineId,
          setupMinutes: op.setupMinutes,
          cycleMinutes: op.cycleMinutes,
        },
      });
    }
    await audit(this.prisma, user, {
      entityType: 'work_order',
      entityId: wo.id,
      action: 'CREATE',
      toStatus: 'DRAFT',
      details: `BOM ${bom.code} rev ${bom.revision}, routing rev ${routing.revision}`,
    });
    await this.events.emit(user, {
      type: 'work_order.created',
      orgId: dto.orgId,
      siteId: dto.siteId,
      entityType: 'workOrder',
      entityId: wo.id,
      payload: { number: wo.number, productId: product.id, quantity: toNumber(wo.quantity), status: 'DRAFT' },
    });
    return decimalView(wo, [...WO_DECIMALS]);
  }

  async transitionWorkOrder(
    user: AuthUser,
    id: string,
    to: string,
    opts: { override?: boolean } = {},
  ) {
    const wo = await this.prisma.workOrder.findUnique({ where: { id } });
    if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
      throw new NotFoundException(`Work order ${id} not found`);
    }
    if (!(WO_TRANSITIONS[wo.status] ?? []).includes(to)) {
      throw invalidState(`Work order cannot move from ${wo.status} to ${to}`);
    }
    if (to === 'RELEASED' && !opts.override) {
      // assertReleaseStock throws 422 on shortage. An explicit authorized
      // exception override waives only this material gate (logged below).
      await this.inventory.assertReleaseStock(wo.orgId, wo.siteId, wo.bomHeaderId, toNumber(wo.quantity));
    }
    const from = wo.status;
    const updated = await this.prisma.workOrder.update({
      where: { id },
      data: {
        status: to as WorkOrderStatus,
        ...(to === 'COMPLETED' ? { completedAt: new Date() } : {}),
        ...(to === 'CLOSED' ? { closedAt: new Date() } : {}),
      },
    });
    await audit(this.prisma, user, {
      entityType: 'work_order',
      entityId: id,
      action: `TRANSITION_${to}`,
      fromStatus: from,
      toStatus: to,
      details: opts.override ? 'released with authorized exception override' : '',
    });
    await this.events.emit(user, {
      type: 'work_order.transitioned',
      orgId: wo.orgId,
      siteId: wo.siteId,
      entityType: 'workOrder',
      entityId: id,
      payload: { from, to, override: !!opts.override },
    });
    return decimalView(updated, [...WO_DECIMALS]);
  }

  async autoReserveWorkOrder(user: AuthUser, id: string) {
    const wo = await this.prisma.workOrder.findUnique({ where: { id } });
    if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
      throw new NotFoundException(`Work order ${id} not found`);
    }
    const reqs = await this.inventory.explodeBom(wo.bomHeaderId, toNumber(wo.quantity));
    const reservations: unknown[] = [];
    for (const r of reqs) {
      const avail = await availableQty(this.prisma, wo.orgId, r.componentId, wo.siteId);
      const qty = Math.min(r.requiredQty, avail);
      if (qty > 0) {
        reservations.push(
          await this.inventory.reserveStock(user, {
            orgId: wo.orgId,
            siteId: wo.siteId,
            productId: r.componentId,
            qty,
            workOrderId: wo.id,
          }),
        );
      }
    }
    return reservations;
  }

  async startOperation(user: AuthUser, id: string, seq: number) {
    const wo = await this.prisma.workOrder.findUnique({ where: { id } });
    if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
      throw new NotFoundException(`Work order ${id} not found`);
    }
    if (!['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(wo.status)) {
      throw invalidState(`Operation cannot start while work order is ${wo.status}`);
    }
    const op = await this.prisma.workOrderOperation.findFirst({
      where: { workOrderId: id, seq },
    });
    if (!op) throw new NotFoundException(`Operation ${seq} not found on work order`);
    if (op.status !== 'PENDING') throw invalidState(`Operation already ${op.status}`);
    const prev = await this.prisma.workOrderOperation.findFirst({
      where: { workOrderId: id, seq: { lt: seq } },
      orderBy: { seq: 'desc' },
    });
    if (prev && prev.status !== 'COMPLETED') {
      throw invalidState(
        `Operation ${prev.seq} ("${prev.name}") must complete before operation ${seq}`,
      );
    }
    const updatedOp = await this.prisma.workOrderOperation.update({
      where: { id: op.id },
      data: { status: 'RUNNING', startedAt: new Date() },
    });
    if (wo.status === 'RELEASED') {
      await this.prisma.workOrder.update({
        where: { id },
        data: { status: 'IN_PROGRESS' as WorkOrderStatus },
      });
    }
    await audit(this.prisma, user, {
      entityType: 'work_order_operation',
      entityId: op.id,
      action: 'START_OPERATION',
      toStatus: 'RUNNING',
    });
    return decimalView(updatedOp, [...OP_DECIMALS]);
  }

  async reportProduction(user: AuthUser, id: string, dto: ReportProductionDto) {
    const wo = await this.prisma.workOrder.findUnique({ where: { id } });
    if (!wo || !canViewRecord(user, wo.orgId, wo.siteId)) {
      throw new NotFoundException(`Work order ${id} not found`);
    }
    if (!['IN_PROGRESS', 'RELEASED'].includes(wo.status)) {
      throw invalidState(`Cannot report production while work order is ${wo.status}`);
    }
    const op = await this.prisma.workOrderOperation.findFirst({
      where: { workOrderId: id, seq: dto.seq },
    });
    if (!op) throw new NotFoundException(`Operation ${dto.seq} not found`);
    if (!['RUNNING', 'PENDING'].includes(op.status)) {
      throw invalidState(
        `Operation is ${op.status}; completed operations cannot accept quantity changes`,
      );
    }
    const good = numField(dto.goodQty ?? 0, 'goodQty', { min: 0 });
    const rejected = numField(dto.rejectedQty ?? 0, 'rejectedQty', { min: 0 });
    const rework = numField(dto.reworkQty ?? 0, 'reworkQty', { min: 0 });
    const scrap = numField(dto.scrapQty ?? 0, 'scrapQty', { min: 0 });
    const reported = good + rejected + rework + scrap;
    const remaining = round2(toNumber(wo.quantity) - toNumber(wo.completedQty));
    if (reported > remaining) {
      throw unprocessable(
        `Reported ${reported} exceeds remaining authorized quantity ${remaining}`,
      );
    }
    const report = await this.prisma.productionReport.create({
      data: {
        orgId: wo.orgId,
        siteId: wo.siteId,
        workOrderId: id,
        operationId: op.id,
        seq: op.seq,
        goodQty: toDecimal(good),
        rejectedQty: toDecimal(rejected),
        reworkQty: toDecimal(rework),
        scrapQty: toDecimal(scrap),
        laborHours: toDecimal(numField(dto.laborHours ?? 0, 'laborHours', { min: 0 })),
        machineHours: toDecimal(numField(dto.machineHours ?? 0, 'machineHours', { min: 0 })),
        reportedBy: user.id,
      },
    });
    await this.prisma.workOrderOperation.update({
      where: { id: op.id },
      data: {
        goodQty: toDecimal(toNumber(op.goodQty) + good),
        rejectedQty: toDecimal(toNumber(op.rejectedQty) + rejected),
        reworkQty: toDecimal(toNumber(op.reworkQty) + rework),
        scrapQty: toDecimal(toNumber(op.scrapQty) + scrap),
        laborHours: toDecimal(toNumber(op.laborHours) + toNumber(report.laborHours)),
        machineHours: toDecimal(toNumber(op.machineHours) + toNumber(report.machineHours)),
      },
    });
    const updatedWo = await this.prisma.workOrder.update({
      where: { id },
      data: {
        goodQty: toDecimal(toNumber(wo.goodQty) + good),
        rejectedQty: toDecimal(toNumber(wo.rejectedQty) + rejected),
        reworkQty: toDecimal(toNumber(wo.reworkQty) + rework),
        scrapQty: toDecimal(toNumber(wo.scrapQty) + scrap),
        completedQty: toDecimal(toNumber(wo.completedQty) + reported),
      },
    });
    await audit(this.prisma, user, {
      entityType: 'production_report',
      entityId: report.id,
      action: 'REPORT',
      details: `op ${op.seq}: good ${good}, rejected ${rejected}, rework ${rework}, scrap ${scrap}`,
    });
    await this.events.emit(user, {
      type: 'production.reported',
      orgId: wo.orgId,
      siteId: wo.siteId,
      entityType: 'workOrder',
      entityId: id,
      payload: { seq: op.seq, goodQty: good, rejectedQty: rejected, reworkQty: rework, scrapQty: scrap },
    });
    return { report: decimalView(report, ['goodQty', 'rejectedQty', 'reworkQty', 'scrapQty', 'laborHours', 'machineHours']), workOrder: decimalView(updatedWo, [...WO_DECIMALS]) };
  }

  async completeOperation(user: AuthUser, id: string, seq: number) {
    const op = await this.prisma.workOrderOperation.findFirst({
      where: { workOrderId: id, seq },
    });
    if (!op) throw new NotFoundException(`Operation ${seq} not found`);
    if (op.status !== 'RUNNING') {
      throw invalidState(`Operation must be RUNNING to complete (is ${op.status})`);
    }
    const updated = await this.prisma.workOrderOperation.update({
      where: { id: op.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await audit(this.prisma, user, {
      entityType: 'work_order_operation',
      entityId: op.id,
      action: 'COMPLETE_OPERATION',
      toStatus: 'COMPLETED',
    });
    return decimalView(updated, [...OP_DECIMALS]);
  }

  async recordDowntime(user: AuthUser, dto: RecordDowntimeDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const machine = await this.prisma.machine.findUnique({ where: { id: dto.machineId } });
    if (!machine || !canViewRecord(user, machine.orgId, machine.siteId)) {
      throw new NotFoundException(`Machine ${dto.machineId} not found`);
    }
    const minutes =
      dto.durationMinutes ??
      (dto.startAt && dto.endAt ? (new Date(dto.endAt).getTime() - new Date(dto.startAt).getTime()) / 60000 : NaN);
    const duration = numField(minutes, 'durationMinutes', { positive: true });
    const event = await this.prisma.downtimeEvent.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        machineId: dto.machineId,
        workOrderId: dto.workOrderId ?? null,
        category: dto.category,
        reason: dto.reason ?? '',
        startAt: dto.startAt ? new Date(dto.startAt) : new Date(),
        endAt: dto.endAt ? new Date(dto.endAt) : new Date(),
        durationMinutes: toDecimal(duration),
        reportedBy: user.id,
      },
    });
    await this.events.emit(user, {
      type: 'downtime.recorded',
      orgId: dto.orgId,
      siteId: dto.siteId,
      entityType: 'downtime',
      entityId: event.id,
      payload: { machineId: dto.machineId, workOrderId: dto.workOrderId ?? null, category: dto.category, durationMinutes: duration },
    });
    return decimalView(event, ['durationMinutes']);
  }

  async kanban(user: AuthUser, query: { orgId?: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const rows = await this.prisma.workOrder.findMany({
      where: { orgId, ...(query.siteId ? { siteId: query.siteId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const board: Record<string, ReturnType<typeof decimalView>[] | unknown[]> = {
      DRAFT: [],
      PLANNED: [],
      RELEASED: [],
      IN_PROGRESS: [],
      ON_HOLD: [],
      COMPLETED: [],
      CLOSED: [],
      CANCELLED: [],
    };
    for (const w of rows.filter((r) => canViewRecord(user, r.orgId, r.siteId))) {
      (board[w.status] as unknown[]).push(decimalView(w, [...WO_DECIMALS]));
    }
    return board;
  }

  async oee(
    user: AuthUser,
    query: { orgId?: string; siteId?: string; windowMinutes?: number; idealCycleMinutes?: number },
  ) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const plannedMinutes = query.windowMinutes ?? 480;
    const from = new Date(Date.now() - plannedMinutes * 60000);
    const downtimeEvents = await this.prisma.downtimeEvent.findMany({
      where: { orgId, startAt: { gte: from }, ...(query.siteId ? { siteId: query.siteId } : {}) },
    });
    const downtimeMinutes = round2(
      downtimeEvents.reduce((s, e) => s + toNumber(e.durationMinutes), 0),
    );
    const reports = await this.prisma.productionReport.findMany({
      where: { orgId, createdAt: { gte: from }, ...(query.siteId ? { siteId: query.siteId } : {}) },
    });
    const goodQty = round2(reports.reduce((s, r) => s + toNumber(r.goodQty), 0));
    const totalQty = round2(
      reports.reduce(
        (s, r) =>
          s + toNumber(r.goodQty) + toNumber(r.rejectedQty) + toNumber(r.reworkQty) + toNumber(r.scrapQty),
        0,
      ),
    );
    const runtimeMinutes = round2(
      reports.reduce((s, r) => s + toNumber(r.machineHours) * 60, 0),
    );
    const idealCycleMinutes = query.idealCycleMinutes ?? 0;
    const result = computeOee({
      plannedMinutes,
      runtimeMinutes,
      downtimeMinutes,
      idealCycleMinutes,
      goodQty,
      totalQty,
    });
    return {
      orgId,
      siteId: query.siteId ?? null,
      plannedMinutes,
      runtimeMinutes,
      downtimeMinutes,
      goodQty,
      totalQty,
      ...result,
    };
  }
}
