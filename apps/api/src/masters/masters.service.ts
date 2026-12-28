import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { audit } from '../common/audit';
import { badRequest, duplicateCode } from '../common/errors';
import { numField, toDecimal, toNumber } from '../common/numerics';
import { canViewRecord, requireOrg, requireSite, resolveListOrg } from '../common/scope.helpers';
import {
  CreateMachineDto,
  CreateWarehouseDto,
  CreateWorkCenterDto,
  SetMachineStatusDto,
} from './dto/create-master.dto';

interface DecimalLike {
  toNumber(): number;
}

function view<T extends object>(row: T & Record<string, unknown>, decimals: string[] = []): T & Record<string, unknown> {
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
export class MastersService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- Warehouses ----------
  async listWarehouses(user: AuthUser, query: { orgId?: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    const rows = await this.prisma.warehouse.findMany({
      where: { orgId, ...(query.siteId ? { siteId: query.siteId } : {}) },
      orderBy: { code: 'asc' },
    });
    return rows.filter((w) => canViewRecord(user, w.orgId, w.siteId));
  }

  async createWarehouse(user: AuthUser, dto: CreateWarehouseDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const existing = await this.prisma.warehouse.findUnique({
      where: { orgId_siteId_code: { orgId: dto.orgId, siteId: dto.siteId, code: dto.code } },
    });
    if (existing) {
      throw duplicateCode(`Warehouse code ${dto.code} already exists at this site`);
    }
    return this.prisma.warehouse.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        code: dto.code,
        name: dto.name,
        address: dto.address ?? '',
      },
    });
  }

  // ---------- Work centres ----------
  async listWorkCenters(user: AuthUser, query: { orgId?: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    const rows = await this.prisma.workCenter.findMany({
      where: { orgId, ...(query.siteId ? { siteId: query.siteId } : {}) },
      orderBy: { code: 'asc' },
    });
    return rows.filter((w) => canViewRecord(user, w.orgId, w.siteId));
  }

  async createWorkCenter(user: AuthUser, dto: CreateWorkCenterDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    return this.prisma.workCenter.create({
      data: { orgId: dto.orgId, siteId: dto.siteId, code: dto.code, name: dto.name },
    });
  }

  // ---------- Machines ----------
  async listMachines(user: AuthUser, query: { orgId?: string; siteId?: string }) {
    const orgId = resolveListOrg(user, query.orgId);
    const rows = await this.prisma.machine.findMany({
      where: { orgId, ...(query.siteId ? { siteId: query.siteId } : {}) },
      orderBy: { code: 'asc' },
    });
    return rows
      .filter((m) => canViewRecord(user, m.orgId, m.siteId))
      .map((m) => view(m, ['hourlyRate']));
  }

  async createMachine(user: AuthUser, dto: CreateMachineDto) {
    requireOrg(user, dto.orgId);
    requireSite(user, dto.siteId);
    const existing = await this.prisma.machine.findUnique({
      where: { orgId_siteId_code: { orgId: dto.orgId, siteId: dto.siteId, code: dto.code } },
    });
    if (existing) {
      throw duplicateCode(`Machine code ${dto.code} already exists at this site`);
    }
    const created = await this.prisma.machine.create({
      data: {
        orgId: dto.orgId,
        siteId: dto.siteId,
        code: dto.code,
        name: dto.name,
        workCenterId: dto.workCenterId ?? null,
        status: 'IDLE',
        hourlyRate: toDecimal(numField(dto.hourlyRate ?? 300, 'hourlyRate', { min: 0 })),
      },
    });
    return view(created, ['hourlyRate']);
  }

  async setMachineStatus(user: AuthUser, id: string, dto: SetMachineStatusDto) {
    const machine = await this.prisma.machine.findUnique({ where: { id } });
    if (!machine) throw new NotFoundException(`Machine ${id} not found`);
    requireOrg(user, machine.orgId);
    requireSite(user, machine.siteId);
    if (!['IDLE', 'SETUP', 'RUNNING', 'PAUSED', 'MAINTENANCE', 'BREAKDOWN', 'OFFLINE'].includes(dto.status)) {
      throw badRequest(`Invalid machine status: ${dto.status}`, 'INVALID_STATUS');
    }
    const updated = await this.prisma.machine.update({
      where: { id },
      data: { status: dto.status, statusReason: dto.reason ?? '' },
    });
    await audit(this.prisma, user, {
      orgId: machine.orgId,
      siteId: machine.siteId,
      entityType: 'machine',
      entityId: machine.id,
      action: 'STATUS',
      toStatus: dto.status,
      details: dto.reason ?? '',
    });
    return view(updated, ['hourlyRate']);
  }
}
