import { IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { MachineStatus } from '@prisma/client';
import type { MACHINE_STATUSES } from '@mos/shared';

export class CreateWarehouseDto {
  @IsString()
  @IsNotEmpty()
  orgId!: string;

  @IsString()
  @IsNotEmpty()
  siteId!: string;

  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  address?: string;
}

export class CreateWorkCenterDto {
  @IsString()
  @IsNotEmpty()
  orgId!: string;

  @IsString()
  @IsNotEmpty()
  siteId!: string;

  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;
}

export class CreateMachineDto {
  @IsString()
  @IsNotEmpty()
  orgId!: string;

  @IsString()
  @IsNotEmpty()
  siteId!: string;

  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  workCenterId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  hourlyRate?: number;
}

export class SetMachineStatusDto {
  @IsEnum(MachineStatus)
  status!: (typeof MACHINE_STATUSES)[number];

  @IsOptional()
  @IsString()
  reason?: string;
}
