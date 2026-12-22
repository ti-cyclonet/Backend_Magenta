import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean, IsEmail, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { ToBoolean } from '../../common/to-boolean';

export class CreateClientDto {
  /** UUID generado en el teléfono (trabajo sin conexión). */
  @IsOptional() @IsUUID()
  id?: string;

  @IsString() @MinLength(2) @MaxLength(160)
  name: string;

  @IsOptional() @IsString() @MaxLength(30)
  documentId?: string;

  @IsOptional() @IsString() @MaxLength(30)
  phone?: string;

  @IsOptional() @IsEmail() @MaxLength(160)
  email?: string;

  @IsOptional() @IsString() @MaxLength(240)
  address?: string;

  @IsOptional() @IsString() @MaxLength(80)
  city?: string;

  @IsOptional() @IsLatitude()
  latitude?: number | null;

  @IsOptional() @IsLongitude()
  longitude?: number | null;

  @IsOptional() @IsString() @MaxLength(2000)
  notes?: string;
}

export class UpdateClientDto extends PartialType(CreateClientDto) {
  /** false = sacarlo del archivo. */
  @IsOptional() @IsBoolean()
  archived?: boolean;
}

export class ListClientsQuery {
  @IsOptional() @IsString() @MaxLength(80)
  q?: string;

  @IsOptional() @ToBoolean() @IsBoolean()
  includeArchived?: boolean;

  @IsOptional() @IsInt() @Min(1) @Max(200)
  take?: number;

  @IsOptional() @IsInt() @Min(0)
  skip?: number;
}
