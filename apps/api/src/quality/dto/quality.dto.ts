import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsJSON,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Disposition, InspectionStage } from '@prisma/client';

export class InspectionParameterDto {
  @IsString()
  key!: string;

  @IsOptional()
  @IsNumber()
  min?: number;

  @IsOptional()
  @IsNumber()
  max?: number;
}

export class CreateInspectionPlanDto {
  @IsString()
  orgId!: string;

  @IsOptional()
  @IsString()
  siteId?: string;

  @IsString()
  productId!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsEnum(InspectionStage)
  stage?: InspectionStage;

  @IsOptional()
  parameters?: InspectionParameterDto[];
}

export class InspectionResultInput {
  @IsString()
  key!: string;

  @IsNumber()
  value!: number;
}

export class PerformInspectionDto {
  @IsString()
  planId!: string;

  @IsOptional()
  @IsString()
  siteId?: string;

  @IsOptional()
  @IsString()
  workOrderId?: string;

  @IsOptional()
  @IsString()
  batchNo?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InspectionResultInput)
  results!: InspectionResultInput[];

  @IsOptional()
  @IsString()
  defect?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  affectedQty?: number;

  @IsOptional()
  @IsBoolean()
  quarantine?: boolean;
}

export class DisposeNcrDto {
  @IsEnum(Disposition)
  disposition!: Disposition;

  @IsOptional()
  @IsString()
  approverNote?: string;
}

export class CreateCapaDto {
  @IsString()
  orgId!: string;

  @IsOptional()
  @IsString()
  siteId?: string;

  @IsOptional()
  @IsString()
  ncrId?: string;

  @IsString()
  problem!: string;

  @IsOptional()
  @IsString()
  rootCause?: string;

  @IsOptional()
  fiveWhys?: unknown[];

  @IsOptional()
  fishbone?: Record<string, unknown>;

  @IsString()
  correctiveAction!: string;

  @IsOptional()
  @IsString()
  preventiveAction?: string;

  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

export class CreateCapaFromNcrDto {
  @IsOptional()
  @IsString()
  problem?: string;

  @IsOptional()
  @IsString()
  rootCause?: string;

  @IsOptional()
  fiveWhys?: unknown[];

  @IsOptional()
  fishbone?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  correctiveAction?: string;

  @IsOptional()
  @IsString()
  preventiveAction?: string;

  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}
