import { OmitType, PartialType } from '@nestjs/swagger';
import {
  IsDateString, IsEnum, IsIn, IsInt, IsLatitude, IsLongitude, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches,
  Max, MaxLength, Min, MinLength, ValidateIf,
} from 'class-validator';
import { CostKind, EquipmentStatus, EvidenceStage, WorkOrderKind, WorkOrderStatus } from '@prisma/client';

/** Id de un técnico, o "none" para lo que no tiene técnico. */
export const TECHNICIAN_FILTER = /^(none|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

export class CreateWorkOrderDto {
  /** UUID generado en el teléfono (trabajo sin conexión). */
  @IsOptional() @IsUUID()
  id?: string;

  @IsUUID()
  clientId: string;

  @IsOptional() @IsUUID()
  equipmentId?: string;

  @IsOptional() @IsEnum(WorkOrderKind)
  kind?: WorkOrderKind;

  @IsString() @MinLength(2) @MaxLength(160)
  title: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;

  @IsOptional() @IsDateString()
  scheduledAt?: string;

  @IsOptional() @IsInt() @Min(5) @Max(24 * 60)
  durationMinutes?: number;

  /** Si no se envía, se usa la del cliente. */
  @IsOptional() @IsString() @MaxLength(240)
  address?: string;

  @IsOptional() @IsLatitude()
  latitude?: number | null;

  @IsOptional() @IsLongitude()
  longitude?: number | null;

  /** Empresa: técnico de su equipo que la hará. */
  @IsOptional() @IsUUID()
  assignedTechnicianId?: string;

  /** Empresa: valor que se le cobra al cliente; el técnico asignado no lo cambia. null lo quita. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000_000)
  agreedAmount?: number | null;
}

/** Asignar, reasignar o (null) dejar sin asignar. */
export class AssignDto {
  @ValidateIf((o) => o.technicianId !== null) @IsUUID()
  technicianId: string | null;
}

/** Cliente y equipo no se cambian: la OT ya es parte de su historia. */
export class UpdateWorkOrderDto extends PartialType(OmitType(CreateWorkOrderDto, ['id', 'clientId', 'equipmentId', 'assignedTechnicianId'] as const)) {
  /** Respuestas al checklist del tipo de equipo, se pueden ir guardando. */
  @IsOptional() @IsObject()
  checklist?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(4000)
  findings?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  recommendations?: string;
}

/** Cambios de estado que no son el cierre (ese tiene su propia ruta). */
export class ChangeStatusDto {
  @IsEnum([WorkOrderStatus.IN_PROGRESS, WorkOrderStatus.ON_HOLD, WorkOrderStatus.CANCELLED])
  status: 'IN_PROGRESS' | 'ON_HOLD' | 'CANCELLED';

  /** Obligatorio al cancelar. */
  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;

  /** Hora del cambio en el teléfono (sin conexión): es la hora de inicio de la OT. */
  @IsOptional() @IsDateString()
  at?: string;
}

export class CompleteWorkOrderDto {
  /** Valor cobrado al cliente, base de la comisión de Magenta. 0 = sin cobro. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000_000)
  chargedAmount: number;

  /** Hora del cierre en el teléfono (sin conexión); por defecto, ahora. */
  @IsOptional() @IsDateString()
  completedAt?: string;

  @IsOptional() @IsObject()
  checklist?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(4000)
  findings?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  recommendations?: string;

  @IsOptional() @IsString() @MaxLength(120)
  signedByName?: string;

  /** Estado en que queda el equipo después del trabajo. */
  @IsOptional() @IsEnum(EquipmentStatus)
  equipmentStatus?: EquipmentStatus;

  /** Próximo mantenimiento sugerido para el equipo. */
  @IsOptional() @IsDateString()
  nextMaintenanceAt?: string;
}

export class ListWorkOrdersQuery {
  @IsOptional() @IsEnum(WorkOrderStatus)
  status?: WorkOrderStatus;

  @IsOptional() @IsUUID()
  clientId?: string;

  @IsOptional() @IsUUID()
  equipmentId?: string;

  /** Empresa: solo las de un técnico (o las suyas, con su propio id); "none" = sin asignar. */
  @IsOptional() @Matches(TECHNICIAN_FILTER, { message: 'assignee debe ser un id o "none"' })
  assignee?: string;

  /** Atrasadas: programadas para un día anterior a hoy (Colombia) y sin iniciar. */
  @IsOptional() @IsIn(['true'])
  overdue?: string;

  /** Agenda: OT programadas desde / hasta. */
  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;

  @IsOptional() @IsInt() @Min(1) @Max(500)
  take?: number;

  @IsOptional() @IsInt() @Min(0)
  skip?: number;
}

export class SummaryQuery {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'period debe ser YYYY-MM' })
  period: string;
}

export class CostDto {
  /** UUID generado en el teléfono (trabajo sin conexión). */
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

export class UpdateCostDto extends PartialType(OmitType(CostDto, ['id'] as const)) {}

/** Campos que acompañan la foto (multipart/form-data, campo "file"). */
export class EvidenceDto {
  /** UUID generado en el teléfono: reintentar la subida no la duplica. */
  @IsUUID()
  id: string;

  @IsOptional() @IsEnum(EvidenceStage)
  stage?: EvidenceStage;

  /** Ítem "photo" del checklist que cumple esta foto. */
  @IsOptional() @IsString() @MaxLength(60)
  checklistKey?: string;

  @IsOptional() @IsString() @MaxLength(200)
  caption?: string;

  /** Hora en que se tomó la foto en el teléfono. */
  @IsOptional() @IsDateString()
  takenAt?: string;
}

/** Calificación del cliente desde el informe por enlace. */
export class RatingDto {
  @IsInt() @Min(1) @Max(5)
  score: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}
