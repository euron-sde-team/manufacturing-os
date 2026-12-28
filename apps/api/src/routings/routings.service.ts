import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { badRequest, invalidState, unprocessable } from '../common/errors';
import { numField, toDecimal, toNumber } from '../common/numerics';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import type { CreateRoutingDto, RoutingOperationDto } from './dto/routing.dto';

interface DecimalLike {
  toNumber(): number;
}

function opView<T extends object>(row: T & Record<string, unknown>, decimals: string[] = []): T & Record<string, unknown> {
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
export class RoutingsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthUser, query: { orgId?: string; siteId?: string; productId?: string; status?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    const rows = await this.prisma.routing.findMany({
      where: {
        orgId,
        ...(query.siteId ? { siteId: query.siteId } : {}),
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
      },
      orderBy: [{ code: 'asc' }, { revision: 'asc' }],
    });
    return rows.filter((r) => canViewRecord(user, r.orgId, r.siteId));
  }

  async getById(user: AuthUser, id: string) {
    const routing = await this.prisma.routing.findUnique({ where: { id } });
    if (!routing || !canViewRecord(user, routing.orgId, routing.siteId)) {
      throw new NotFoundException(`Routing ${id} not found`);
    }
    const operations = await this.prisma.routingOperation.findMany({
      where: { routingId: id },
      orderBy: { seq: 'asc' },
    });
    return {
      ...routing,
      operations: operations.map((op) =>
        opView(op, ['setupMinutes', 'cycleMinutes', 'laborRatePerHour', 'machineRatePerHour']),
      ),
    };
  }

  async create(user: AuthUser, dto: CreateRoutingDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product || !canViewRecord(user, product.orgId, product.siteId)) {
      throw new NotFoundException(`Product ${dto.productId} not found`);
    }
    this.assertSeqsUnique(dto.operations ?? []);
    const created = await this.prisma.routing.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        productId: dto.productId,
        code: dto.code,
        revision: dto.revision,
        status: 'DRAFT',
      },
    });
    for (const op of dto.operations ?? []) {
      await this.addOperation(user, created.id, op);
    }
    return this.getById(user, created.id);
  }

  async release(user: AuthUser, id: string) {
    const routing = await this.prisma.routing.findUnique({ where: { id } });
    if (!routing || !canViewRecord(user, routing.orgId, routing.siteId)) {
      throw new NotFoundException(`Routing ${id} not found`);
    }
    requireOrg(user, routing.orgId);
    requireSite(user, routing.siteId);
    if (routing.status !== 'DRAFT') {
      throw invalidState(`Routing must be DRAFT to release, currently ${routing.status}`);
    }
    const ops = await this.prisma.routingOperation.count({ where: { routingId: id } });
    if (ops === 0) {
      throw unprocessable('Cannot release a routing with no operations');
    }
    const updated = await this.prisma.routing.update({
      where: { id },
      data: { status: 'RELEASED' },
    });
    await audit(this.prisma, user, {
      orgId: routing.orgId,
      siteId: routing.siteId,
      entityType: 'routing',
      entityId: id,
      action: 'RELEASE',
      fromStatus: 'DRAFT',
      toStatus: 'RELEASED',
    });
    return updated;
  }

  async obsolete(user: AuthUser, id: string) {
    const routing = await this.prisma.routing.findUnique({ where: { id } });
    if (!routing || !canViewRecord(user, routing.orgId, routing.siteId)) {
      throw new NotFoundException(`Routing ${id} not found`);
    }
    requireOrg(user, routing.orgId);
    requireSite(user, routing.siteId);
    if (routing.status !== 'RELEASED') {
      throw invalidState(`Only a RELEASED routing can be made OBSOLETE, currently ${routing.status}`);
    }
    const updated = await this.prisma.routing.update({
      where: { id },
      data: { status: 'OBSOLETE' },
    });
    await audit(this.prisma, user, {
      orgId: routing.orgId,
      siteId: routing.siteId,
      entityType: 'routing',
      entityId: id,
      action: 'OBSOLETE',
      fromStatus: 'RELEASED',
      toStatus: 'OBSOLETE',
    });
    return updated;
  }

  private assertSeqsUnique(ops: RoutingOperationDto[]) {
    const seen = new Set<number>();
    for (const op of ops) {
      if (seen.has(op.seq)) throw badRequest(`Duplicate operation sequence ${op.seq}`);
      seen.add(op.seq);
    }
  }

  private async loadEditableRouting(user: AuthUser, routingId: string) {
    const routing = await this.prisma.routing.findUnique({ where: { id: routingId } });
    if (!routing || !canViewRecord(user, routing.orgId, routing.siteId)) {
      throw new NotFoundException(`Routing ${routingId} not found`);
    }
    requireOrg(user, routing.orgId);
    requireSite(user, routing.siteId);
    if (routing.status !== 'DRAFT') {
      throw invalidState('Routing is released and immutable');
    }
    return routing;
  }

  async addOperation(user: AuthUser, routingId: string, dto: RoutingOperationDto) {
    const routing = await this.loadEditableRouting(user, routingId);
    const existing = await this.prisma.routingOperation.findFirst({
      where: { routingId, seq: dto.seq },
    });
    if (existing) throw badRequest(`Duplicate operation sequence ${dto.seq}`);
    const created = await this.prisma.routingOperation.create({
      data: {
        orgId: routing.orgId,
        routingId,
        seq: numField(dto.seq, 'seq', { positive: true }),
        name: dto.name,
        workCenterId: dto.workCenterId ?? null,
        machineId: dto.machineId ?? null,
        setupMinutes: toDecimal(numField(dto.setupMinutes ?? 0, 'setupMinutes', { min: 0 })),
        cycleMinutes: toDecimal(numField(dto.cycleMinutes ?? 0, 'cycleMinutes', { min: 0 })),
        laborRatePerHour: toDecimal(numField(dto.laborRatePerHour ?? 0, 'laborRatePerHour', { min: 0 })),
        machineRatePerHour: toDecimal(numField(dto.machineRatePerHour ?? 0, 'machineRatePerHour', { min: 0 })),
        qualityCheckpoint: dto.qualityCheckpoint ?? false,
        dependsOnSeq: dto.dependsOnSeq ?? null,
      },
    });
    return opView(created, ['setupMinutes', 'cycleMinutes', 'laborRatePerHour', 'machineRatePerHour']);
  }
}
