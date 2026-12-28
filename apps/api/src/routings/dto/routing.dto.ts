import { IsArray, IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class RoutingOperationDto {
  @IsNumber()
  @Min(1)
  seq!: number;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  workCenterId?: string;

  @IsOptional()
  @IsString()
  machineId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  setupMinutes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  cycleMinutes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  laborRatePerHour?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  machineRatePerHour?: number;

  @IsOptional()
  @IsBoolean()
  qualityCheckpoint?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(1)
  dependsOnSeq?: number;
}

export class CreateRoutingDto {
  @IsString()
  @IsNotEmpty()
  orgId!: string;

  @IsString()
  @IsNotEmpty()
  siteId!: string;

  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  revision!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RoutingOperationDto)
  operations?: RoutingOperationDto[];
}
