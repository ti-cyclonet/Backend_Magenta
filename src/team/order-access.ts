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

/** Valor del filtro por técnico para las órdenes que todavía no tiene nadie. */
export const UNASSIGNED = 'none';

/**
 * Orden abierta de una empresa que nadie tiene. Cuando la hace el dueño queda
 * asignada a él mismo; las de Shotra siempre son suyas.
 */
const NOBODY: Prisma.WorkOrderWhereInput = {
  assignedTechnicianId: null,
  source: 'DIRECT',
  status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] },
};

export const isUnassigned = (wo: { assignedTechnicianId: string | null; source: string; status: string }): boolean =>
  !wo.assignedTechnicianId && wo.source === 'DIRECT' && ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'].includes(wo.status);

/**
 * Órdenes de la empresa que hace una persona (o sin asignar). El dueño incluye
 * las cerradas sin técnico: son anteriores al equipo o de Shotra.
 */
export function doneBy(companyId: string, who: string): Prisma.WorkOrderWhereInput {
  if (who === UNASSIGNED) return { technicianId: companyId, ...NOBODY };
  if (who !== companyId) return { technicianId: companyId, assignedTechnicianId: who };
  return { technicianId: companyId, OR: [{ assignedTechnicianId: companyId }, { assignedTechnicianId: null, NOT: NOBODY }] };
}

/** Lo que solo decide la empresa (cancelar, reprogramar, asignar). */
export function assertOwner(wo: { technicianId: string }, technicianId: string, what: string): void {
  if (roleIn(wo, technicianId) !== 'OWNER') throw new ForbiddenException(`Solo la empresa puede ${what}`);
}

/**
 * Comprueba que el técnico sigue en el equipo y bloquea su vínculo hasta que
 * termine la transacción: no se le asigna una orden mientras lo retiran.
 */
export async function lockActiveMember(tx: Prisma.TransactionClient, companyId: string, technicianId: string): Promise<void> {
  // «La hago yo»: la empresa se asigna la orden a sí misma.
  if (technicianId === companyId) {
    if (await tx.technician.count({ where: { id: companyId, teamName: { not: null } } })) return;
    throw new ConflictException('Cree primero su equipo de trabajo');
  }
  const { count } = await tx.teamMember.updateMany({
    where: { companyId, activeTechnicianId: technicianId },
    data: { updatedAt: new Date() },
  });
  if (!count) throw new ConflictException('Ese técnico ya no está en su equipo de trabajo');
}
