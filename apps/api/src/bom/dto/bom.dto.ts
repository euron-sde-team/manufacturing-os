import { IsArray, IsDateString, IsNotEmpty, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class BomItemDto {
  @IsString()
  @IsNotEmpty()
  componentId!: string;

  @IsNumber()
  @Min(0)
  qtyPerParent!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  scrapPct?: number;
}

export class CreateBomDto {
  @IsString()
  @IsNotEmpty()
  orgId!: string;

  @IsString()
  @IsNotEmpty()
  siteId!: string;

  @IsString()
  @IsNotEmpty()
  parentProductId!: string;

  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  revision!: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BomItemDto)
  items?: BomItemDto[];
}

export class UpdateBomItemDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  qtyPerParent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  scrapPct?: number;
}
