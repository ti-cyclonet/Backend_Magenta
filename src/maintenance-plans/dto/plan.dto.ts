import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class MaintenancePlanDto {
  @IsInt() @Min(1) @Max(52)
  every: number;

  @IsIn(['WEEKS', 'MONTHS'])
  unit: 'WEEKS' | 'MONTHS';

  /** Fecha y hora de la próxima visita. */
  @IsDateString()
  nextDueAt: string;

  @IsOptional() @IsInt() @Min(15) @Max(1440)
  durationMinutes?: number;

  /** Cuántos días antes se crea la OT (0 a 30). */
  @IsOptional() @IsInt() @Min(0) @Max(30)
  leadDays?: number;

  @IsOptional() @IsString() @MaxLength(160)
  title?: string;

  @IsOptional() @IsBoolean()
  active?: boolean;

  /** Empresa: técnico fijo de las OT del plan. null lo quita; si no viene, no cambia. */
  @IsOptional() @IsUUID()
  assignedTechnicianId?: string | null;
}
