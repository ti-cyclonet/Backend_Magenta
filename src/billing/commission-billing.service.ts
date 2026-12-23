import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizaClient } from '../commissions/authoriza.client';
import { CommissionSchemeSource } from '../commissions/commission-scheme.source';
import { bogotaPeriod, cutoffDate, inBillingWindow, invoiceDates, periodStartDate } from './billing-calendar';

/**
 * Facturación de las comisiones de Magenta (misma lógica que Shotra).
 *
 * Cada OT cerrada con valor cobrado deja un cargo ACCRUED. No se factura por
 * OT: desde el día de corte (5 días antes del día de pago, hora de Colombia)
 * y hasta fin de mes, a cada técnico cuyo acumulado llegue al mínimo del
 * esquema (o lo supere, por cualquier monto) se le emite UNA factura en
 * Authoriza con todo lo acumulado, ligada a su contrato de uso
 * (MAGENTA COMISIONES). Se paga en FactoNet; el impago sigue el ciclo de
 * Authoriza (suspende y cancela el contrato, y con él el rol tecnicoMagenta).
 * Quien no llega al mínimo sigue acumulando.
 *
 * Para no facturar dos veces, los cargos se reservan (invoicedPeriodKey) antes
 * de llamar a Authoriza y se liberan si la factura no se creó. Si se creó pero
 * no se pudo marcar aquí, quedan reservados sin factura y se avisa en el log.
 */
@Injectable()
export class CommissionBillingService {
  private readonly logger = new Logger(CommissionBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authoriza: AuthorizaClient,
    private readonly schemes: CommissionSchemeSource,
  ) {}

  /** 6:00 a. m. de Colombia, todos los días; solo factura en la ventana de corte. */
  @Cron('0 11 * * *')
  async cutoffCron() {
    if (!inBillingWindow(new Date())) return;
    await this.runCutoff();
  }

  async runCutoff(now: Date = new Date()) {
    const period = bogotaPeriod(now);
    const threshold = await this.schemes.billingThreshold(period);

    const stuck = await this.prisma.commissionCharge.count({
      where: { status: 'ACCRUED', invoicedPeriodKey: { not: null } },
    });
    if (stuck > 0) {
      this.logger.warn(`${stuck} cargo(s) de comisión reservados sin factura: revisar si la factura se creó en Authoriza`);
    }

    const accrued = await this.prisma.commissionCharge.findMany({
      // Las apartadas por un cobro en línea abierto las descuenta Mercado Pago.
      where: { status: 'ACCRUED', invoicedPeriodKey: null, onlineChargeId: null },
      include: { technician: true },
      orderBy: { periodKey: 'asc' },
    });
    const byTechnician = new Map<string, typeof accrued>();
    for (const c of accrued) {
      const list = byTechnician.get(c.technicianId) ?? [];
      list.push(c);
      byTechnician.set(c.technicianId, list);
    }

    let invoiced = 0;
    let deferred = 0;
    for (const [technicianId, charges] of byTechnician) {
      const total = Math.round(charges.reduce((sum, c) => sum + c.commissionAmount, 0));
      if (total < threshold) {
        deferred++;
        continue;
      }
      const already = await this.prisma.commissionCharge.count({
        where: { technicianId, invoicedPeriodKey: period, status: { in: ['INVOICED', 'PAID'] } },
      });
      if (already > 0) {
        deferred++;
        continue;
      }
      if (await this.invoiceTechnician(charges, total, period, now)) invoiced++;
    }

    this.logger.log(`Corte de comisiones ${period} (desde ${cutoffDate(now)}): ${invoiced} facturado(s), ${deferred} acumulando`);
    return { invoiced, deferred };
  }

  private async invoiceTechnician(
    charges: {
      id: string;
      periodKey: string;
      technician: { id: string; authorizaUserId: string; authorizaCommissionContractId: string | null };
    }[],
    total: number,
    period: string,
    now: Date,
  ): Promise<boolean> {
    const ids = charges.map((c) => c.id);
    const technician = charges[0].technician;

    const claimed = await this.prisma.commissionCharge.updateMany({
      where: { id: { in: ids }, status: 'ACCRUED', invoicedPeriodKey: null, onlineChargeId: null },
      data: { invoicedPeriodKey: period },
    });
    if (claimed.count !== ids.length) {
      await this.release(ids, period);
      this.logger.warn(`Técnico ${technician.id}: sus cargos cambiaron durante el corte; se reintenta mañana`);
      return false;
    }

    let invoice: any;
    try {
      const usage = await this.authoriza.usageContract(technician.authorizaUserId);
      const { issueDate, expirationDate } = invoiceDates(now);
      invoice = await this.authoriza.createInvoice({
        value: total,
        issueDate,
        expirationDate,
        userId: technician.authorizaUserId,
        contractId: usage.contractId,
        concept: `Comisiones de uso de Magenta (${charges.length} orden${charges.length === 1 ? '' : 'es'} de trabajo)`,
        periodStart: periodStartDate(charges[0].periodKey),
        periodEnd: issueDate,
        status: 'Issued',
      });
      if (technician.authorizaCommissionContractId !== usage.contractId) {
        await this.prisma.technician.update({
          where: { id: technician.id },
          data: { authorizaCommissionContractId: usage.contractId },
        });
      }
    } catch (err: any) {
      if (!invoice) {
        await this.release(ids, period);
        this.logger.error(`Técnico ${technician.id}: no se pudo facturar ${total}: ${err.message}`);
        return false;
      }
    }

    const invoiceId = String(invoice?.id ?? '');
    await this.prisma.commissionCharge.updateMany({
      where: { id: { in: ids } },
      data: { status: 'INVOICED', authorizaInvoiceId: invoiceId, invoicedAt: now },
    });
    this.logger.log(`Técnico ${technician.id}: factura ${invoice?.code ?? invoiceId} por ${total} (${ids.length} cargos)`);
    return true;
  }

  private release(ids: string[], period: string) {
    return this.prisma.commissionCharge.updateMany({
      where: { id: { in: ids }, status: 'ACCRUED', invoicedPeriodKey: period },
      data: { invoicedPeriodKey: null },
    });
  }

  /** Cada 2 horas: las facturas pagadas en FactoNet marcan sus cargos como PAID. */
  @Cron('0 */2 * * *')
  async reconcileCron() {
    await this.reconcilePayments();
  }

  async reconcilePayments() {
    const invoiced = await this.prisma.commissionCharge.findMany({
      where: { status: 'INVOICED', authorizaInvoiceId: { not: null } },
      select: { id: true, authorizaInvoiceId: true },
    });
    const byInvoice = new Map<string, string[]>();
    for (const c of invoiced) {
      const list = byInvoice.get(c.authorizaInvoiceId!) ?? [];
      list.push(c.id);
      byInvoice.set(c.authorizaInvoiceId!, list);
    }

    let paid = 0;
    for (const [invoiceId, ids] of byInvoice) {
      try {
        const invoice = await this.authoriza.getInvoice(invoiceId);
        if (invoice?.status === 'Paid') {
          await this.prisma.commissionCharge.updateMany({
            where: { id: { in: ids }, status: 'INVOICED' },
            data: { status: 'PAID', paidAt: invoice.paymentDate ? new Date(invoice.paymentDate) : new Date() },
          });
          paid += ids.length;
        }
      } catch (err: any) {
        this.logger.warn(`No se pudo conciliar la factura ${invoiceId}: ${err.message}`);
      }
    }
    if (paid) this.logger.log(`Conciliación: ${paid} cargo(s) pagados`);
    return { paid };
  }
}
