import { Type } from 'class-transformer';
import { IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

class KotizaClientDto {
  @IsString() @MinLength(1) @MaxLength(160)
  name: string;

  @IsOptional() @IsString() @MaxLength(30)
  phone?: string | null;

  @IsOptional() @IsEmail()
  email?: string | null;
}

/** Cómo está hoy una cita de Kotiza. Siempre llega completa: repetirla no hace daño. */
export class KotizaAppointmentDto {
  /** Dueño del negocio en Kotiza: el mismo usuario de Authoriza en las dos apps. */
  @IsUUID()
  authorizaUserId: string;

  @IsString() @MaxLength(80)
  businessName: string;

  /**
   * CONFIRMED: tiene orden, en esa fecha. PENDING: el cliente pidió otra hora y
   * falta confirmarla (la orden queda sin fecha). CANCELLED: se cancela la orden.
   */
  @IsIn(['CONFIRMED', 'PENDING', 'CANCELLED'])
  status: 'CONFIRMED' | 'PENDING' | 'CANCELLED';

  @IsDateString()
  scheduledAt: string;

  @IsInt() @Min(5) @Max(24 * 60)
  durationMinutes: number;

  @IsString() @MinLength(2) @MaxLength(160)
  title: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string | null;

  @IsOptional() @IsString() @MaxLength(240)
  address?: string | null;

  /** Precio que vio el cliente en su cotización. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000_000)
  quotedPrice?: number | null;

  /** La canceló el cliente (true) o el negocio (false). */
  @IsOptional() @IsIn([true, false])
  cancelledByClient?: boolean;

  @ValidateNested() @Type(() => KotizaClientDto)
  client: KotizaClientDto;
}

/** Rango para consultar las horas ocupadas. */
export class BusyQuery {
  @IsDateString()
  from: string;

  @IsDateString()
  to: string;
}
