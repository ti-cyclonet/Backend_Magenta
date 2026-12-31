import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { InternalKeyGuard } from '../common/internal-key.guard';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;

interface ActivityRow { userId: string; lastAt: Date | string; events7: number; events30: number }

/** Uso y cifras de Magenta para el inicio de Authoriza (entre backends, con la clave interna). */
@ApiExcludeController()
@Public()
@UseGuards(InternalKeyGuard)
@Controller('internal/metrics')
export class EcosystemMetricsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async metrics() {
    const now = new Date();
    const since7 = new Date(now.getTime() - 7 * DAY_MS);
    const since30 = new Date(now.getTime() - 30 * DAY_MS);
    const [activity, orders30, completed30, accrued, accruedTechnicians] = await Promise.all([
      this.prisma.$queryRaw<ActivityRow[]>`
        SELECT t."authorizaUserId" AS "userId", MAX(e.at) AS "lastAt",
               (COUNT(*) FILTER (WHERE e.at >= ${since7}))::int AS "events7",
               (COUNT(*) FILTER (WHERE e.at >= ${since30}))::int AS "events30"
          FROM (
            SELECT "technicianId" AS tid, "createdAt" AS at FROM work_orders
            UNION ALL SELECT "technicianId", "startedAt" FROM work_orders WHERE "startedAt" IS NOT NULL
            UNION ALL SELECT "technicianId", "completedAt" FROM work_orders WHERE "completedAt" IS NOT NULL
          ) e
          JOIN technicians t ON t.id = e.tid
         GROUP BY t."authorizaUserId"`,
      this.prisma.workOrder.count({ where: { createdAt: { gte: since30 } } }),
      this.prisma.workOrder.count({ where: { completedAt: { gte: since30 }, status: 'COMPLETED' } }),
      this.prisma.commissionCharge.aggregate({ where: { status: 'ACCRUED' }, _sum: { commissionAmount: true }, _count: true }),
      this.prisma.commissionCharge.groupBy({ by: ['technicianId'], where: { status: 'ACCRUED' } }),
    ]);
    return {
      application: 'Magenta',
      startedAt: new Date(now.getTime() - process.uptime() * 1000).toISOString(),
      activity,
      metrics: {
        orders30,
        completed30,
        commissionAccrued: Math.round(accrued._sum.commissionAmount ?? 0),
        commissionCharges: accrued._count,
        commissionUsers: accruedTechnicians.length,
      },
    };
  }
}
