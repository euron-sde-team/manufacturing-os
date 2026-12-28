import { IsBoolean, IsDateString, IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { DowntimeCategory } from '@prisma/client';

export class CreateWorkOrderDto {
  @IsString()
  @IsNotEmpty()
  orgId!: string;

  @IsString()
  @IsNotEmpty()
  siteId!: string;

  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsOptional()
  @IsString()
  bomHeaderId?: string;

  @IsOptional()
  @IsString()
  routingId?: string;

  @IsNumber()
  @Min(0)
  quantity!: number;

  @IsOptional()
  @IsString()
  priority?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  supervisorId?: string;
}

export class TransitionWorkOrderDto {
  @IsString()
  @IsNotEmpty()
  to!: string;

  @IsOptional()
  @IsBoolean()
  override?: boolean;
}

export class ReportProductionDto {
  @IsNumber()
  seq!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  goodQty?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rejectedQty?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  reworkQty?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  scrapQty?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  laborHours?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  machineHours?: number;
}

export class RecordDowntimeDto {
  @IsString()
  @IsNotEmpty()
  orgId!: string;

  @IsString()
  @IsNotEmpty()
  siteId!: string;

  @IsString()
  @IsNotEmpty()
  machineId!: string;

  @IsOptional()
  @IsString()
  workOrderId?: string;

  @IsEnum(DowntimeCategory)
  category!: DowntimeCategory;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsDateString()
  startAt?: string;

  @IsOptional()
  @IsDateString()
  endAt?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  durationMinutes?: number;
}
