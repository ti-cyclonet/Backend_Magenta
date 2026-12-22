import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_SELECT } from '../technician-pay/pay-rules';
import { REPEAT_WINDOW_DAYS, computeIndicators, windowStart } from './indicators';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class IndicatorsService {
  constructor(private readonly prisma: PrismaService) {}

  async forTechnician(technicianId: string, months: number, now = new Date()) {
    const from = new Date(Math.min(windowStart(months, now).getTime(), now.getTime() - REPEAT_WINDOW_DAYS * DAY_MS));
    const [completed, open, overdue, rating] = await Promise.all([
      this.prisma.workOrder.findMany({
        where: { technicianId, status: 'COMPLETED', completedAt: { gte: from } },
        select: {
          id: true, kind: true, createdAt: true, scheduledAt: true, startedAt: true, completedAt: true, chargedAmount: true, clientRating: true,
          costs: { select: { total: true } },
          commissionCharge: { select: { commissionAmount: true } },
          technicianPay: { select: PAY_SELECT },
          client: { select: { id: true, name: true } },
          equipment: { select: { id: true, name: true } },
        },
      }),
      this.prisma.workOrder.count({ where: { technicianId, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } } }),
      this.prisma.workOrder.count({ where: { technicianId, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] }, scheduledAt: { lt: now } } }),
      // La calificación es de toda la historia (llega poco a poco).
      this.prisma.workOrder.aggregate({ where: { technicianId, clientRating: { not: null } }, _avg: { clientRating: true }, _count: { clientRating: true } }),
    ]);

    const result = computeIndicators(
      completed.map((o) => ({
        id: o.id,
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
      })),
      { months, now },
    );
    return {
      ...result,
      open,
      overdue,
      rating: {
        average: rating._avg.clientRating === null ? null : Math.round(rating._avg.clientRating * 10) / 10,
        count: rating._count.clientRating,
      },
    };
  }
}
