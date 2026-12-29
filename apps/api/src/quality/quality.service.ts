import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DISPOSITIONS } from '@mos/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { badRequest, duplicateCode, invalidState, unprocessable } from '../common/errors';
import { numField, round2, toDecimal, toNumber } from '../common/numerics';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import { EventsService } from '../events/events.service';
import type {
  CreateCapaDto,
  CreateCapaFromNcrDto,
  CreateInspectionPlanDto,
  DisposeNcrDto,
  PerformInspectionDto,
} from './dto/quality.dto';

interface Param {
  key: string;
  min?: number | null;
  max?: number | null;
}

function toJsonValue(v: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(v ?? null)) as Prisma.InputJsonValue;
}

export function evaluateMeasurement(input: { min?: number | null; max?: number | null; value: number }) {
  const v = numField(input.value, 'measurement', { min: 0 });
  if (input.min != null && v < input.min) return { value: v, result: 'FAIL', reason: `${v} below minimum ${input.min}` };
  if (input.max != null && v > input.max) return { value: v, result: 'FAIL', reason: `${v} above maximum ${input.max}` };
  return { value: v, result: 'PASS', reason: 'Within acceptance range' };
}

/** Port of v1 evaluateInspection: unknown parameters are refused, any FAIL fails the inspection. */
export function evaluateInspection(
  parameters: Param[],
  results: Array<{ key: string; value: number }>,
) {
  const evaluated = results.map((r) => {
    const param = parameters.find((p) => p.key === r.key);
    if (!param) throw badRequest(`Unknown inspection parameter: ${r.key}`);
    return { ...r, ...evaluateMeasurement({ min: param.min, max: param.max, value: r.value }) };
  });
  return { results: evaluated, overall: evaluated.some((r) => r.result === 'FAIL') ? 'FAIL' : 'PASS' };
}

/**
 * Quality (v1 services.js port): inspection plans, evaluation with automatic
 * NCR creation on FAIL, NCR disposition (REWORK reopens, others close),
 * CAPA with mandatory verification before close, and the X-bar SPC chart.
 */
@Injectable()
export class QualityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  async listInspectionPlans(user: AuthUser, query: { orgId?: string; siteId?: string; productId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const rows = await this.prisma.inspectionPlan.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.productId ? { productId: query.productId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.filter((p) => canViewRecord(user, p.orgId, p.siteId));
  }

  async createInspectionPlan(user: AuthUser, dto: CreateInspectionPlanDto) {
    requireOrg(user, dto.orgId);
    if (dto.siteId) requireSite(user, dto.siteId);
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product || !canViewRecord(user, product.orgId, product.siteId)) {
      throw new NotFoundException(`Product ${dto.productId} not found`);
    }
    const plan = await this.prisma.inspectionPlan.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId ?? null,
        productId: dto.productId,
        name: dto.name,
        stage: dto.stage ?? 'IN_PROCESS',
        status: 'ACTIVE',
        parameters: toJsonValue(dto.parameters ?? []),
      },
    });
    await audit(this.prisma, user, {
      entityType: 'inspection_plan',
      entityId: plan.id,
      action: 'CREATE',
      details: dto.name,
    });
    return plan;
  }

  async performInspection(user: AuthUser, dto: PerformInspectionDto) {
    const plan = await this.prisma.inspectionPlan.findUnique({ where: { id: dto.planId } });
    if (!plan || !canViewRecord(user, plan.orgId, plan.siteId)) {
      throw new NotFoundException(`Inspection plan ${dto.planId} not found`);
    }
    const { results, overall } = evaluateInspection(plan.parameters as unknown as Param[], dto.results ?? []);
    const insp = await this.prisma.inspection.create({
      data: {
        orgId: plan.orgId,
        siteId: dto.siteId ?? plan.siteId ?? null,
        planId: plan.id,
        workOrderId: dto.workOrderId ?? null,
        batchNo: dto.batchNo ?? null,
        results: toJsonValue(results),
        overall,
        inspectedBy: user.id,
        status: overall === 'PASS' ? 'PASSED' : 'FAILED',
      },
    });
    if (overall === 'FAIL') {
      const ncr = await this.prisma.ncr.create({
        data: {
          orgId: plan.orgId,
          siteId: insp.siteId,
          inspectionId: insp.id,
          workOrderId: dto.workOrderId ?? null,
          productId: plan.productId,
          defect: dto.defect ?? 'Inspection failed',
          affectedQty: toDecimal(numField(dto.affectedQty ?? 0, 'affectedQty', { min: 0 })),
          status: 'OPEN',
          quarantined: !!dto.quarantine,
          disposition: null,
          createdBy: user.id,
        },
      });
      // Prisma.Decimal columns reject plain numbers through InputJsonValue;
      // re-fetch the created inspection with the NCR link set.
      const linked = await this.prisma.inspection.update({
        where: { id: insp.id },
        data: { ncrId: ncr.id },
      });
      await audit(this.prisma, user, {
        entityType: 'inspection',
        entityId: insp.id,
        action: 'FAIL',
        toStatus: 'FAILED',
        details: `NCR ${ncr.id} created`,
      });
      await this.events.emit(user, {
        type: 'inspection.failed',
        orgId: plan.orgId,
        siteId: insp.siteId,
        entityType: 'inspection',
        entityId: insp.id,
        payload: { ncrId: ncr.id, workOrderId: dto.workOrderId ?? null, defect: dto.defect ?? 'Inspection failed' },
      });
      await this.events.emit(user, {
        type: 'ncr.created',
        orgId: plan.orgId,
        siteId: insp.siteId,
        entityType: 'ncr',
        entityId: ncr.id,
        payload: { inspectionId: insp.id, workOrderId: dto.workOrderId ?? null, quarantined: !!dto.quarantine },
      });
      return linked;
    }
    return insp;
  }

  async listNcrs(user: AuthUser, query: { orgId?: string; siteId?: string; status?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const rows = await this.prisma.ncr.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.filter((n) => canViewRecord(user, n.orgId, n.siteId)).map((n) => ({
      ...n,
      affectedQty: toNumber(n.affectedQty),
    }));
  }

  async disposeNcr(user: AuthUser, ncrId: string, dto: DisposeNcrDto) {
    const ncr = await this.prisma.ncr.findUnique({ where: { id: ncrId } });
    if (!ncr || !canViewRecord(user, ncr.orgId, ncr.siteId)) {
      throw new NotFoundException(`NCR ${ncrId} not found`);
    }
    if (!(DISPOSITIONS as readonly string[]).includes(dto.disposition)) {
      throw badRequest(`Invalid disposition: ${dto.disposition}`);
    }
    if (ncr.status === 'CLOSED') throw invalidState('NCR is closed');
    const updated = await this.prisma.ncr.update({
      where: { id: ncrId },
      data: {
        disposition: dto.disposition,
        status: dto.disposition === 'REWORK' ? 'REWORK' : 'CLOSED',
        disposedBy: user.id,
        approverNote: dto.approverNote ?? '',
      },
    });
    await audit(this.prisma, user, {
      entityType: 'ncr',
      entityId: ncrId,
      action: 'DISPOSITION',
      toStatus: dto.disposition,
    });
    await this.events.emit(user, {
      type: 'ncr.disposed',
      orgId: ncr.orgId,
      siteId: ncr.siteId,
      entityType: 'ncr',
      entityId: ncrId,
      payload: { disposition: dto.disposition, status: updated.status },
    });
    return { ...updated, affectedQty: toNumber(updated.affectedQty) };
  }

  async createCapa(user: AuthUser, dto: CreateCapaDto) {
    requireOrg(user, dto.orgId);
    if (dto.siteId) requireSite(user, dto.siteId);
    const capa = await this.prisma.capa.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId ?? null,
        ncrId: dto.ncrId ?? null,
        problem: dto.problem,
        rootCause: dto.rootCause ?? '',
        fiveWhys: toJsonValue(dto.fiveWhys ?? []),
        fishbone: toJsonValue(dto.fishbone ?? {}),
        correctiveAction: dto.correctiveAction,
        preventiveAction: dto.preventiveAction ?? '',
        ownerId: dto.ownerId ?? user.id,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        status: 'OPEN',
        verified: false,
      },
    });
    await audit(this.prisma, user, { entityType: 'capa', entityId: capa.id, action: 'CREATE' });
    return capa;
  }

  async createCapaFromNcr(user: AuthUser, ncrId: string, dto: CreateCapaFromNcrDto = {}) {
    const ncr = await this.prisma.ncr.findUnique({ where: { id: ncrId } });
    if (!ncr || !canViewRecord(user, ncr.orgId, ncr.siteId)) {
      throw new NotFoundException(`NCR ${ncrId} not found`);
    }
    if (ncr.status === 'CLOSED') throw invalidState('NCR is closed');
    const open = await this.prisma.capa.findFirst({
      where: { ncrId: ncr.id, status: { not: 'CLOSED' } },
    });
    if (open) throw duplicateCode('An open CAPA already exists for this NCR');
    return this.createCapa(user, {
      orgId: ncr.orgId,
      siteId: ncr.siteId ?? undefined,
      ncrId: ncr.id,
      problem: dto.problem ?? ncr.defect ?? 'Nonconformance',
      rootCause: dto.rootCause,
      fiveWhys: dto.fiveWhys,
      fishbone: dto.fishbone,
      correctiveAction:
        dto.correctiveAction ?? `Corrective action for NCR: ${ncr.defect ?? 'Nonconformance'}`,
      preventiveAction: dto.preventiveAction,
      ownerId: dto.ownerId,
      dueDate: dto.dueDate,
    });
  }

  async verifyCapa(user: AuthUser, capaId: string) {
    const capa = await this.prisma.capa.findUnique({ where: { id: capaId } });
    if (!capa || !canViewRecord(user, capa.orgId, capa.siteId)) {
      throw new NotFoundException(`CAPA ${capaId} not found`);
    }
    const updated = await this.prisma.capa.update({
      where: { id: capaId },
      data: { verified: true, verifiedBy: user.id },
    });
    await audit(this.prisma, user, { entityType: 'capa', entityId: capaId, action: 'VERIFY' });
    return updated;
  }

  async closeCapa(user: AuthUser, capaId: string) {
    const capa = await this.prisma.capa.findUnique({ where: { id: capaId } });
    if (!capa || !canViewRecord(user, capa.orgId, capa.siteId)) {
      throw new NotFoundException(`CAPA ${capaId} not found`);
    }
    if (!capa.verified) throw unprocessable('CAPA cannot close without verification');
    const updated = await this.prisma.capa.update({
      where: { id: capaId },
      data: { status: 'CLOSED' },
    });
    await audit(this.prisma, user, { entityType: 'capa', entityId: capaId, action: 'CLOSE', toStatus: 'CLOSED' });
    return updated;
  }

  async listCapas(user: AuthUser, query: { orgId?: string; siteId?: string; ncrId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const rows = await this.prisma.capa.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.ncrId ? { ncrId: query.ncrId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.filter((c) => canViewRecord(user, c.orgId, c.siteId));
  }

  async spcChart(
    user: AuthUser,
    query: { orgId?: string; siteId?: string; planId: string; parameterKey: string },
  ) {
    if (!query.planId || !query.parameterKey) {
      throw badRequest('planId and parameterKey query parameters are required');
    }
    const orgId = resolveListOrg(user, query.orgId);
    if (query.siteId) requireSite(user, query.siteId);
    const inspections = await this.prisma.inspection.findMany({
      where: {
        orgId,
        planId: query.planId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    const values: Array<{ inspectionId: string; at: Date; value: number; result?: string }> = [];
    for (const insp of inspections) {
      const results = (insp.results as Array<{ key: string; value: number; result?: string }>) ?? [];
      for (const r of results) {
        if (r.key === query.parameterKey) {
          values.push({ inspectionId: insp.id, at: insp.createdAt, value: r.value, result: r.result });
        }
      }
    }
    values.sort((a, b) => a.at.getTime() - b.at.getTime());
    const n = values.length;
    const mean = n ? round2(values.reduce((s, v) => s + v.value, 0) / n) : 0;
    const stdDev = n > 1 ? round2(Math.sqrt(values.reduce((s, v) => s + (v.value - mean) ** 2, 0) / (n - 1))) : 0;
    const ucl = round2(mean + 3 * stdDev);
    const lcl = round2(mean - 3 * stdDev);
    return {
      planId: query.planId,
      parameterKey: query.parameterKey,
      samples: values.length,
      mean,
      stdDev,
      lcl,
      ucl,
      points: values.map((v) => ({
        ...v,
        outOfControl: n > 1 && (v.value > ucl || v.value < lcl),
      })),
    };
  }
}
