import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_SELECT } from '../technician-pay/pay-rules';
import { doneBy } from '../team/order-access';
import { REPEAT_WINDOW_DAYS, TeamPerson, computeIndicators, computeTeam, windowStart } from './indicators';

const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN = { status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } } satisfies Prisma.WorkOrderWhereInput;

@Injectable()
export class IndicatorsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * De la cuenta completa o, con `who`, solo de lo que hace una persona del
   * equipo. A la empresa le llega además `team`, para comparar.
   */
  async forTechnician(technicianId: string, months: number, who?: string, now = new Date()) {
    const mine: Prisma.WorkOrderWhereInput = who ? doneBy(technicianId, who) : { technicianId };
    const from = new Date(Math.min(windowStart(months, now).getTime(), now.getTime() - REPEAT_WINDOW_DAYS * DAY_MS));
    const [completed, open, overdue, rating, people] = await Promise.all([
      this.prisma.workOrder.findMany({
        where: { ...mine, status: 'COMPLETED', completedAt: { gte: from } },
        select: {
          id: true, assignedTechnicianId: true, kind: true, createdAt: true, scheduledAt: true, startedAt: true, completedAt: true, chargedAmount: true, clientRating: true,
          costs: { select: { total: true } },
          commissionCharge: { select: { commissionAmount: true } },
          technicianPay: { select: PAY_SELECT },
          client: { select: { id: true, name: true } },
          equipment: { select: { id: true, name: true } },
        },
      }),
      this.prisma.workOrder.count({ where: { ...mine, AND: OPEN } }),
      this.prisma.workOrder.count({ where: { ...mine, AND: OPEN, scheduledAt: { lt: now } } }),
      // La calificación es de toda la historia (llega poco a poco).
      this.prisma.workOrder.aggregate({ where: { ...mine, clientRating: { not: null } }, _avg: { clientRating: true }, _count: { clientRating: true } }),
      this.people(technicianId),
    ]);

    const orders = completed.map((o) => ({
      id: o.id,
      executorId: o.assignedTechnicianId ?? technicianId,
      kind: o.kind,
      createdAt: o.createdAt,
      scheduledAt: o.scheduledAt,
      startedAt: o.startedAt,
      completedAt: o.completedAt!,
      chargedAmount: o.chargedAmount,
      costs: o.costs,
      commissionAmount: o.commissionCharge?.commissionAmount ?? null,
      technicianPay: o.technicianPay,
      clientId: o.client.id,
      clientName: o.client.name,
      equipmentId: o.equipment?.id ?? null,
      equipmentName: o.equipment?.name ?? null,
      clientRating: o.clientRating,
    }));
    const result = computeIndicators(orders, { months, now });
    return {
      ...result,
      // Con filtro por persona no hay con quién comparar.
      team: people && !who ? computeTeam(orders, people, { months, now }) : null,
      open,
      overdue,
      rating: {
        average: rating._avg.clientRating === null ? null : Math.round(rating._avg.clientRating * 10) / 10,
        count: rating._count.clientRating,
      },
    };
  }

  /** La empresa y sus técnicos, con los que ya se retiraron. null si no es empresa. */
  private async people(technicianId: string): Promise<TeamPerson[] | null> {
    const me = await this.prisma.technician.findUnique({
      where: { id: technicianId },
      select: {
        teamName: true, displayName: true,
        teamMembers: { select: { status: true, technician: { select: { id: true, displayName: true } } } },
      },
    });
    if (!me?.teamName) return null;
    return [
      { id: technicianId, name: me.displayName, self: true, active: true },
      ...me.teamMembers.map((m) => ({ id: m.technician.id, name: m.technician.displayName, self: false, active: m.status === 'ACTIVE' })),
    ];
  }
}
