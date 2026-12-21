import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Quién puede ver y trabajar una OT: su dueño (el técnico independiente o la
 * empresa) y el técnico asignado, mientras siga en el equipo de esa empresa.
 * Es la única regla de acceso a órdenes, fotos, costos e informe.
 */
export function visibleTo(technicianId: string): Prisma.WorkOrderWhereInput {
  return {
    OR: [
      { technicianId },
      {
        assignedTechnicianId: technicianId,
        technician: { teamMembers: { some: { activeTechnicianId: technicianId } } },
      },
    ],
  };
}

export type OrderRole = 'OWNER' | 'ASSIGNEE';

export const roleIn = (wo: { technicianId: string }, technicianId: string): OrderRole =>
  wo.technicianId === technicianId ? 'OWNER' : 'ASSIGNEE';

/** Lo que solo decide la empresa (cancelar, reprogramar, asignar). */
export function assertOwner(wo: { technicianId: string }, technicianId: string, what: string): void {
  if (roleIn(wo, technicianId) !== 'OWNER') throw new ForbiddenException(`Solo la empresa puede ${what}`);
}

/**
 * Comprueba que el técnico sigue en el equipo y bloquea su vínculo hasta que
 * termine la transacción: no se le asigna una orden mientras lo retiran.
 */
export async function lockActiveMember(tx: Prisma.TransactionClient, companyId: string, technicianId: string): Promise<void> {
  const { count } = await tx.teamMember.updateMany({
    where: { companyId, activeTechnicianId: technicianId },
    data: { updatedAt: new Date() },
  });
  if (!count) throw new ConflictException('Ese técnico ya no está en su equipo de trabajo');
}
