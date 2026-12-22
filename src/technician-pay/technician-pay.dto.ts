import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const MAX = 1_000_000_000;
/** Órdenes en una sola liquidación. */
export const MAX_ORDERS = 300;

export class PayRateDto {
  /** null quita la tarifa (la del técnico vuelve a ser la general). */
  @ValidateIf((o) => o.type !== null) @IsIn(['PERCENT', 'FIXED'])
  type: 'PERCENT' | 'FIXED' | null;

  /** Porcentaje (hasta 100) o pesos por orden. */
  @ValidateIf((o) => o.type !== null) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX)
  value?: number;

  /** Solo con porcentaje: sobre lo cobrado, o sobre lo cobrado menos los costos. */
  @IsOptional() @IsIn(['CHARGED', 'NET_COSTS'])
  base?: 'CHARGED' | 'NET_COSTS';
}

export class PayAmountDto {
  /** Valor para esta orden; null vuelve a usar la tarifa. */
  // Sin conversión implícita: null no debe convertirse en 0.
  @Transform(({ obj }) => obj.amount)
  @ValidateIf((o) => o.amount !== null) @IsNumber({ maxDecimalPlaces: 0 }) @Min(0) @Max(MAX)
  amount: number | null;
}

export class CreateSettlementDto {
  /** UUID generado en la app: reintentar no crea otra. */
  @IsUUID()
  id: string;

  @IsUUID()
  technicianId: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_ORDERS) @ArrayUnique() @IsUUID(undefined, { each: true })
  workOrderIds: string[];

  /** Bonos o reembolsos (+), anticipos o descuentos (−). */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 0 }) @Min(-MAX) @Max(MAX)
  adjustment?: number;

  @IsOptional() @trim() @IsString() @MaxLength(200)
  adjustmentNote?: string;

  /** Total que vio la empresa: si algo cambió mientras tanto, se rechaza. */
  @IsNumber({ maxDecimalPlaces: 0 })
  expectedTotal: number;
}

export class SettlementPaidDto {
  // Sin conversión implícita: el texto "false" no debe valer como true.
  @Transform(({ obj }) => obj.paid)
  @IsBoolean()
  paid: boolean;

  /** Cómo se pagó: «Nequi», «efectivo», número de transferencia. */
  @IsOptional() @trim() @IsString() @MaxLength(120)
  reference?: string;
}
