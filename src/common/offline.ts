import { ConflictException } from '@nestjs/common';

/**
 * Altas idempotentes para el trabajo sin conexión: la app del técnico puede
 * mandar el id (UUID) que generó en el teléfono. Si ese registro ya existe y
 * es del mismo técnico, se devuelve tal cual (un reenvío no lo duplica); si
 * es de otro técnico, el id está tomado.
 */
export function assertSameOwner(existing: { technicianId: string | null } | null, technicianId: string) {
  if (existing && existing.technicianId !== technicianId) {
    throw new ConflictException('Ese id ya está en uso');
  }
  return existing;
}
