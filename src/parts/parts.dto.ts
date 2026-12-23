import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
  MinLength, ValidateNested,
} from 'class-validator';
import { ToBoolean } from '../common/to-boolean';
import { PartItemType } from './inout.client';

export class SearchPartsQuery {
  @IsOptional() @IsString() @MaxLength(80)
  q?: string;

  /** Solo de un almacén: para agregar otro repuesto al mismo pedido. */
  @IsOptional() @IsString() @MaxLength(100)
  storeId?: string;
}

export class PartLineDto {
  @IsIn(['product', 'material', 'material_t'])
  itemType: PartItemType;

  @IsUUID()
  itemId: string;

  @IsInt() @Min(1) @Max(99)
  quantity: number;
}

export class PartQuoteDto {
  @IsString() @MaxLength(100)
  storeId: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PartLineDto)
  items: PartLineDto[];

  @IsOptional() @IsIn(['DELIVERY', 'PICKUP'])
  fulfillment?: 'DELIVERY' | 'PICKUP';

  @IsOptional() @IsString() @MaxLength(60)
  deliveryZone?: string;
}

export class CreatePartOrderDto extends PartQuoteDto {
  @IsUUID()
  id: string;

  @IsIn(['CONTADO', 'CONTRA_ENTREGA', 'MITAD_MITAD'])
  paymentPlan: string;

  /** Total que vio el técnico: si cambió, no se pide. */
  @IsNumber() @Min(0)
  expectedTotal: number;

  @IsString() @MinLength(2) @MaxLength(120)
  name: string;

  @Matches(/^[+\d][\d\s-]{6,24}$/, { message: 'Escriba un teléfono válido' })
  phone: string;

  @IsOptional() @IsString() @MaxLength(240)
  address?: string;

  /** Llevarlo al lugar del trabajo: solo si el técnico lo elige en este pedido. */
  @IsOptional() @ToBoolean() @IsBoolean()
  toJobSite?: boolean;

  @IsOptional() @IsString() @MaxLength(300)
  notes?: string;

  /** Términos y tratamiento de datos de la tienda, aceptados en este pedido. */
  @Equals(true, { message: 'Acepte los términos del almacén para pedir' })
  acceptTerms: boolean;

  @Equals(true, { message: 'Autorice el tratamiento de sus datos para pedir' })
  acceptHabeasData: boolean;

  @IsString() @MaxLength(20)
  termsVersion: string;

  @IsString() @MaxLength(20)
  habeasDataVersion: string;
}
