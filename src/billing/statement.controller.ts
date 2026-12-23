import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { PrismaService } from '../prisma/prisma.service';
import { CommissionSchemeSource } from '../commissions/commission-scheme.source';
import { capUsage } from '../commissions/commission-calc';
import { bogotaPeriod, cutoffDate } from './billing-calendar';

@ApiTags('commissions')
@ApiBearerAuth()
@Controller('commissions')
export class StatementController {
  constructor(
    private readonly technicians: TechniciansService,
    private readonly prisma: PrismaService,
    private readonly schemes: CommissionSchemeSource,
  ) {}

  /**
   * Estado de cuenta del técnico: lo acumulado (por facturar), lo facturado
   * (por pagar en FactoNet) y lo pagado, con el mínimo, el próximo corte y lo
   * que lleva cada técnico hacia el tope del mes.
   */
  @Get('statement')
  async statement(@CurrentUser() user: AuthUser) {
    const technicianId = await this.technicians.idFor(user);
    const period = bogotaPeriod();
    const [charges, totals, monthlyCap, owner, month, reserved] = await Promise.all([
      this.prisma.commissionCharge.findMany({
        where: { technicianId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { workOrder: { select: { code: true, title: true } } },
      }),
      this.prisma.commissionCharge.groupBy({
        by: ['status'],
        where: { technicianId },
        _sum: { commissionAmount: true },
      }),
      this.schemes.monthlyCap(period),
      this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId }, select: { id: true, displayName: true } }),
      this.prisma.commissionCharge.findMany({
        where: { technicianId, periodKey: period },
        select: {
          commissionAmount: true, uncappedAmount: true, status: true,
          workOrder: { select: { assignedTechnician: { select: { id: true, displayName: true } } } },
        },
      }),
      this.prisma.commissionCharge.aggregate({
        where: { technicianId, status: 'ACCRUED', onlineChargeId: { not: null } },
        _sum: { commissionAmount: true },
      }),
    ]);
    const onlinePendingTotal = reserved._sum.commissionAmount ?? 0;
    const sum = (status: string) => totals.find((t) => t.status === status)?._sum.commissionAmount ?? 0;
    return {
      currentPeriod: period,
      nextCutoff: cutoffDate(),
      billingThreshold: await this.schemes.billingThreshold(period),
      monthlyCap,
      ratePercent: (await this.schemes.commissionFor(100_000, period))?.ratePercent ?? null,
      // Vacío si no hay tope.
      capUsage: monthlyCap == null ? [] : capUsage(month.map((c) => ({ ...c, assigned: c.workOrder.assignedTechnician })), owner),
      accruedTotal: sum('ACCRUED') - onlinePendingTotal,
      // Apartada por cobros en línea abiertos: se descuenta del pago, no se factura.
      onlinePendingTotal,
      invoicedTotal: sum('INVOICED'),
      paidTotal: sum('PAID'),
      charges: charges.map((c) => ({
        id: c.id,
        workOrderCode: c.workOrder.code,
        workOrderTitle: c.workOrder.title,
        source: c.source,
        grossAmount: c.grossAmount,
        ratePercent: c.ratePercent,
        commissionAmount: c.commissionAmount,
        uncappedAmount: c.uncappedAmount,
        periodKey: c.periodKey,
        status: c.status,
        authorizaInvoiceId: c.authorizaInvoiceId,
        invoicedAt: c.invoicedAt,
        paidAt: c.paidAt,
        online: c.onlineChargeId !== null,
      })),
    };
  }
}
