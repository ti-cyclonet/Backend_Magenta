import { Transform } from 'class-transformer';
import {
  IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { CollectionAccountStatus } from '@prisma/client';

export const DOCUMENT_TYPES = ['CC', 'CE', 'NIT', 'PAS', 'PPT'] as const;
const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** Datos del técnico para sus cuentas de cobro. */
export class IssuerDto {
  @Trim() @IsString() @MinLength(3, { message: 'Escriba su nombre completo o razón social' }) @MaxLength(160)
  legalName: string;

  @IsIn(DOCUMENT_TYPES)
  documentType: string;

  @Trim() @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9.\- ]{3,24}$/, { message: 'Revise el número de documento' })
  documentNumber: string;

  @IsOptional() @Trim() @IsString() @MaxLength(240)
  billingAddress?: string;

  @IsOptional() @Trim() @IsString() @MaxLength(500)
  paymentInfo?: string;

  @IsBoolean()
  notVatResponsible: boolean;

  /** Para continuar el consecutivo que el técnico ya lleva. */
  @IsOptional() @IsInt() @Min(1) @Max(9_999_999)
  nextNumber?: number;
}

export class IssueCollectionAccountDto {
  /** UUID generado en el teléfono: reintentar no emite dos. */
  @IsUUID()
  id: string;

  @Trim() @IsString() @MinLength(3, { message: 'Escriba el concepto' }) @MaxLength(500)
  concept: string;

  @Trim() @IsString() @MinLength(2, { message: 'Escriba el nombre del cliente' }) @MaxLength(160)
  clientName: string;

  @IsOptional() @Trim() @IsString() @MaxLength(30)
  clientDocument?: string;

  @IsOptional() @IsDateString()
  dueAt?: string;
}

export class MarkPaidDto {
  @IsBoolean()
  paid: boolean;
}

export class VoidDto {
  @Trim() @IsString() @MinLength(3, { message: 'Escriba el motivo' }) @MaxLength(300)
  reason: string;
}

export class ListCollectionAccountsQuery {
  @IsOptional() @IsEnum(CollectionAccountStatus)
  status?: CollectionAccountStatus;

  @IsOptional() @IsInt() @Min(1) @Max(200)
  take?: number;

  @IsOptional() @IsInt() @Min(0)
  skip?: number;
}
