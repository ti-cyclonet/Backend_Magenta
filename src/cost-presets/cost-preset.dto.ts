import { OmitType, PartialType } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CostKind } from '@prisma/client';

/** Precio frecuente del técnico: los mismos límites que un costo de la OT. */
export class CostPresetDto {
  /** UUID generado en el teléfono: reenviar no lo duplica. */
  @IsOptional() @IsUUID()
  id?: string;

  @IsEnum(CostKind)
  kind: CostKind;

  @IsString() @MinLength(1) @MaxLength(200)
  description: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(100000)
  quantity?: number;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000_000)
  unitCost: number;
}

export class UpdateCostPresetDto extends PartialType(OmitType(CostPresetDto, ['id'] as const)) {}
