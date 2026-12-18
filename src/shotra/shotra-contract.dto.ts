import { Type } from 'class-transformer';
import { IsDateString, IsEmail, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested, IsBoolean } from 'class-validator';

class ShotraPartyDto {
  /** Id del usuario en Authoriza (sub del JWT en las dos apps). */
  @IsUUID()
  authorizaUserId: string;

  @IsOptional() @IsString() @MaxLength(160)
  name?: string;

  @IsOptional() @IsString() @MaxLength(30)
  phone?: string;

  @IsOptional() @IsEmail()
  email?: string;
}

/** Equipo que el solicitante eligió en Shotra (del catálogo de Magenta). */
class ShotraEquipmentDto {
  /** Clave del tipo de equipo de Magenta: 'aire-acondicionado', 'ascensor'... */
  @IsString() @MaxLength(60)
  typeKey: string;

  @IsOptional() @IsString() @MaxLength(120)
  typeName?: string;

  @IsOptional() @IsString() @MaxLength(80)
  brand?: string;

  @IsOptional() @IsString() @MaxLength(80)
  model?: string;

  /** Dónde está dentro del sitio: "Sala", "Torre A"... */
  @IsOptional() @IsString() @MaxLength(120)
  location?: string;
}

class ShotraRequestDto {
  @IsString() @MaxLength(160)
  title: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;

  @IsOptional() @IsString() @MaxLength(120)
  category?: string;

  @IsOptional() @IsDateString()
  scheduledAt?: string;

  @IsOptional() @IsString() @MaxLength(300)
  address?: string;

  @IsOptional() @IsLatitude()
  latitude?: number;

  @IsOptional() @IsLongitude()
  longitude?: number;

  @IsOptional() @ValidateNested() @Type(() => ShotraEquipmentDto)
  equipment?: ShotraEquipmentDto;
}

/** Contrato firmado en Shotra que se vuelve una OT en Magenta. */
export class ShotraContractDto {
  @IsUUID()
  contractId: string;

  @IsString() @MaxLength(40)
  code: string;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000_000)
  agreedPrice: number;

  @IsOptional() @IsString() @MaxLength(3)
  currency?: string;

  @ValidateNested() @Type(() => ShotraPartyDto)
  provider: ShotraPartyDto;

  @ValidateNested() @Type(() => ShotraPartyDto)
  requester: ShotraPartyDto;

  @ValidateNested() @Type(() => ShotraRequestDto)
  request: ShotraRequestDto;
}

/** Shotra avisa que el contrato se canceló (lo canceló el cliente o el técnico). */
export class ShotraCancelledDto {
  @IsUUID()
  providerAuthorizaUserId: string;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;

  @IsOptional() @IsBoolean()
  byRequester?: boolean;
}
