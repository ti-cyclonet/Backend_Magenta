import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean, IsDateString, IsEnum, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { ToBoolean } from '../../common/to-boolean';
import { EquipmentStatus } from '@prisma/client';

export class CreateEquipmentDto {
  /** UUID generado en el teléfono (trabajo sin conexión). */
  @IsOptional() @IsUUID()
  id?: string;

  @IsUUID()
  clientId: string;

  @IsUUID()
  typeId: string;

  @IsString() @MinLength(2) @MaxLength(120)
  name: string;

  @IsOptional() @IsString() @MaxLength(80)
  brand?: string;

  @IsOptional() @IsString() @MaxLength(80)
  model?: string;

  @IsOptional() @IsString() @MaxLength(80)
  serial?: string;

  @IsOptional() @IsString() @MaxLength(160)
  location?: string;

  /** Valores de los campos del tipo de equipo: { [key]: valor }. */
  @IsOptional() @IsObject()
  attributes?: Record<string, unknown>;

  @IsOptional() @IsDateString()
  installedAt?: string;

  @IsOptional() @IsDateString()
  nextMaintenanceAt?: string;

  @IsOptional() @IsEnum(EquipmentStatus)
  status?: EquipmentStatus;
}

export class UpdateEquipmentDto extends PartialType(CreateEquipmentDto) {
  @IsOptional() @IsBoolean()
  archived?: boolean;
}

export class ListEquipmentQuery {
  @IsOptional() @IsUUID()
  clientId?: string;

  @IsOptional() @IsUUID()
  typeId?: string;

  @IsOptional() @IsEnum(EquipmentStatus)
  status?: EquipmentStatus;

  @IsOptional() @IsString() @MaxLength(80)
  q?: string;

  /** Equipos con mantenimiento previsto hasta esta fecha (vencidos incluidos). */
  @IsOptional() @IsDateString()
  dueBefore?: string;

  @IsOptional() @ToBoolean() @IsBoolean()
  includeArchived?: boolean;

  @IsOptional() @IsInt() @Min(1) @Max(200)
  take?: number;

  @IsOptional() @IsInt() @Min(0)
  skip?: number;
}
