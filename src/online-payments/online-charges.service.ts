import { BadGatewayException, ConflictException, HttpException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OnlineCharge, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MercadoPagoClient, MpPayment } from './mercadopago.client';
import { chargeReference, isAvailable, mpDate, verifyWebhookSignature } from './mercadopago.config';
import { PaymentAccountsService } from './payment-accounts.service';

/** Días que el cliente tiene para pagar con el enlace. */
export const CHARGE_DAYS = 7;
const HOUR = 3_600_000;
/** Consultar a Mercado Pago como mucho cada tanto, aunque la pantalla pregunte seguido. */
const CHECK_EVERY_MS = 4_000;

/**
 * Cobro en línea de una OT terminada. El dinero va directo a la cuenta del
 * técnico y Mercado Pago separa la comisión de Magenta, que así no se factura:
 * mientras el cobro está abierto queda apartada (CommissionCharge.onlineChargeId)
 * y al pagarse queda PAID. Reglas: docs/COBRO_EN_LINEA.md.
 */
@Injectable()
export class OnlineChargesService {
  private readonly logger = new Logger(OnlineChargesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mp: MercadoPagoClient,
    private readonly accounts: PaymentAccountsService,
  ) {}

  /** El cobro de la orden (null si no hay). Si está abierto, le pregunta a Mercado Pago. */
  async get(technicianId: string, workOrderId: string) {
    await this.ownOrder(technicianId, workOrderId);
    const charge = await this.current(workOrderId);
    if (charge?.status !== 'CREATED') return charge && view(charge);
    try {
      return view(await this.sync(charge));
    } catch (err: any) {
      // Sin respuesta de Mercado Pago se muestra lo último que se supo.
      this.logger.warn(`Cobro ${charge.id}: no se pudo consultar: ${err.message}`);
      return view(charge);
    }
  }

  async create(technicianId: string, workOrderId: string) {
    this.accounts.assertAvailable();
    const wo = await this.ownOrder(technicianId, workOrderId);
    if (wo.status !== 'COMPLETED') throw new ConflictException('El cobro en línea se hace cuando la orden está terminada');
    if (wo.source === 'SHOTRA') throw new ConflictException('Esta orden se paga por Shotra');
    const amount = Math.round(wo.chargedAmount ?? 0);
    if (amount <= 0) throw new ConflictException('Esta orden no tiene valor cobrado');

    const before = await this.current(workOrderId);
    if (before?.status === 'PAID') return view(before);
    if (before?.status === 'CREATED') {
      const now = await this.sync(before);
      if (now.status === 'PAID' || (now.status === 'CREATED' && now.checkoutUrl && now.expiresAt.getTime() > Date.now())) return view(now);
      if (now.status === 'CREATED') {
        // Recién creado por otra petición y aún sin enlace.
        if (!now.checkoutUrl && Date.now() - now.createdAt.getTime() < 60_000) throw new ConflictException('El cobro se está preparando. Intente en un momento.');
        await this.close(now.id, 'EXPIRED');
      }
    }
    if (await this.prisma.collectionAccount.count({ where: { workOrderId, status: 'PAID' } })) {
      throw new ConflictException('La cuenta de cobro de esta orden ya está marcada como pagada');
    }

    const id = randomUUID();
    const expiresAt = new Date(Date.now() + CHARGE_DAYS * 24 * HOUR);
    const charge = await this.reserve({ id, workOrderId, technicianId, amount, expiresAt });
    try {
      const pref = await this.accounts.withToken(technicianId, (token, c) =>
        this.mp.createPreference(c, token, {
          items: [{ id: wo.code, title: `${wo.code} · ${wo.title}`.slice(0, 250), quantity: 1, unit_price: amount, currency_id: 'COP' }],
          external_reference: chargeReference(id),
          marketplace_fee: charge.fee,
          notification_url: `${c.publicApiUrl}/online-payments/webhook?c=${id}`,
          back_urls: { success: `${c.appUrl}/pago/recibido`, pending: `${c.appUrl}/pago/en-proceso`, failure: `${c.appUrl}/pago/no-aprobado` },
          auto_return: 'approved',
          statement_descriptor: 'MAGENTA',
          expires: true,
          expiration_date_to: mpDate(expiresAt),
          // Un recibo para pagar en efectivo tampoco sirve después de esa fecha.
          date_of_expiration: mpDate(expiresAt),
        }),
      );
      if (!pref?.id || !pref.init_point) throw new Error('Mercado Pago no devolvió el enlace');
      return view(await this.prisma.onlineCharge.update({ where: { id }, data: { preferenceId: pref.id, checkoutUrl: pref.init_point } }));
    } catch (err: any) {
      await this.close(id, 'CANCELLED');
      if (err instanceof HttpException) throw err;
      this.logger.warn(`Cobro de la OT ${wo.code}: ${err.message}`);
      throw new BadGatewayException('Mercado Pago no pudo crear el cobro. Intente de nuevo en unos minutos.');
    }
  }

  /** El técnico recibió el pago de otra forma: el enlace deja de servir. */
  async cancel(technicianId: string, workOrderId: string) {
    await this.ownOrder(technicianId, workOrderId);
    const charge = await this.current(workOrderId);
    if (charge?.status !== 'CREATED') return charge && view(charge);
    const now = await this.sync(charge, true);
    if (now.status !== 'CREATED') return view(now);
    if (now.mpStatus === 'pending' || now.mpStatus === 'in_process') {
      throw new ConflictException('El cliente ya empezó a pagar y Mercado Pago lo está procesando. Espere el resultado antes de anular.');
    }
    await this.expireAtProvider(now);
    await this.close(now.id, 'CANCELLED');
    return null;
  }

  /** Aviso de Mercado Pago. Solo dice qué pago cambió: el estado se consulta allá. */
  async webhook(input: { chargeId?: string; signature?: string; requestId?: string; query: Record<string, unknown>; body: any }) {
    const c = this.accounts.config();
    if (!isAvailable(c)) return { result: 'unavailable' };
    const paymentId = String(input.query['data.id'] ?? input.body?.data?.id ?? '');
    if (!verifyWebhookSignature({ signature: input.signature, requestId: input.requestId, dataId: paymentId }, c.webhookSecret)) {
      throw new UnauthorizedException('Firma no válida');
    }
    const type = input.body?.type ?? input.query.type;
    if (type !== 'payment' || !paymentId || !input.chargeId) return { result: 'ignored' };
    const charge = await this.prisma.onlineCharge.findUnique({ where: { id: String(input.chargeId) } });
    if (!charge) return { result: 'ignored' };
    const payment = await this.accounts.withToken(charge.technicianId, (token, conf) => this.mp.getPayment(conf, token, paymentId));
    return { result: (await this.apply(charge, payment)).status };
  }

  /** Cada 2 horas: revisa los abiertos (por si se perdió un aviso) y cierra los vencidos. */
  @Cron('20 */2 * * *')
  async sweep() {
    if (!isAvailable(this.accounts.config())) return;
    const open = await this.prisma.onlineCharge.findMany({ where: { status: 'CREATED' }, orderBy: { createdAt: 'asc' } });
    for (const charge of open) {
      try {
        const now = await this.sync(charge, true);
        if (now.status === 'CREATED' && now.expiresAt.getTime() + HOUR < Date.now()) await this.close(now.id, 'EXPIRED');
      } catch (err: any) {
        this.logger.warn(`Cobro ${charge.id}: no se pudo revisar: ${err.message}`);
        // Sin acceso a la cuenta (la desconectó allá) no se puede saber más: a los 3 días de vencido se cierra.
        if (charge.expiresAt.getTime() + 72 * HOUR < Date.now()) await this.close(charge.id, 'EXPIRED');
      }
    }
  }

  // ── Internos ──

  private async ownOrder(technicianId: string, id: string) {
    const wo = await this.prisma.workOrder.findFirst({ where: { id, technicianId } });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    return wo;
  }

  /** El vigente (abierto o pagado); si no hay, el último devuelto. */
  private async current(workOrderId: string): Promise<OnlineCharge | null> {
    return (
      (await this.prisma.onlineCharge.findUnique({ where: { activeWorkOrderId: workOrderId } })) ??
      (await this.prisma.onlineCharge.findFirst({ where: { workOrderId, status: { in: ['PAID', 'REFUNDED'] } }, orderBy: { createdAt: 'desc' } }))
    );
  }

  /** Crea el cobro y aparta la comisión, si todavía no se ha facturado. */
  private async reserve(data: { id: string; workOrderId: string; technicianId: string; amount: number; expiresAt: Date }): Promise<OnlineCharge> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // El pago anterior se devolvió y vuelve a cobrar: la comisión vuelve a correr.
        await tx.commissionCharge.updateMany({
          where: { workOrderId: data.workOrderId, status: 'WAIVED', commissionAmount: { gt: 0 }, onlineChargeId: { not: null } },
          data: { status: 'ACCRUED', paidAt: null, onlineChargeId: null },
        });
        const { count } = await tx.commissionCharge.updateMany({
          where: { workOrderId: data.workOrderId, status: 'ACCRUED', invoicedPeriodKey: null, onlineChargeId: null },
          data: { onlineChargeId: data.id },
        });
        const commission = count ? await tx.commissionCharge.findUniqueOrThrow({ where: { workOrderId: data.workOrderId } }) : null;
        return tx.onlineCharge.create({ data: { ...data, activeWorkOrderId: data.workOrderId, fee: commission?.commissionAmount ?? 0 } });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('El cobro se está preparando. Intente en un momento.');
      }
      throw err;
    }
  }

  /** Cierra un cobro abierto y suelta la comisión, que vuelve al corte mensual. */
  private async close(id: string, status: 'CANCELLED' | 'EXPIRED') {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.onlineCharge.updateMany({ where: { id, status: 'CREATED' }, data: { status, activeWorkOrderId: null } });
      if (count) await tx.commissionCharge.updateMany({ where: { onlineChargeId: id, status: 'ACCRUED' }, data: { onlineChargeId: null } });
    });
  }

  private expireAtProvider(charge: OnlineCharge) {
    return this.accounts
      .withToken(charge.technicianId, (token, c) =>
        this.mp.updatePreference(c, token, charge.preferenceId!, { expires: true, expiration_date_to: mpDate(new Date()), date_of_expiration: mpDate(new Date()) }),
      )
      .catch((err) => {
        if (err instanceof HttpException) throw err;
        this.logger.warn(`Cobro ${charge.id}: no se pudo anular: ${err.message}`);
        throw new BadGatewayException('No pudimos anular el cobro en Mercado Pago. Intente de nuevo.');
      });
  }

  private async sync(charge: OnlineCharge, now = false): Promise<OnlineCharge> {
    if (!charge.preferenceId) return charge;
    if (!now && charge.checkedAt && Date.now() - charge.checkedAt.getTime() < CHECK_EVERY_MS) return charge;
    const payments = await this.accounts.withToken(charge.technicianId, (token, c) => this.mp.paymentsOf(c, token, chargeReference(charge.id)));
    let current = await this.prisma.onlineCharge.update({ where: { id: charge.id }, data: { checkedAt: new Date() } });
    for (const p of payments) current = await this.apply(current, p);
    return current;
  }

  /** Lleva el estado de un pago al cobro, la comisión y la cuenta de cobro. Repetirlo no cambia nada. */
  private async apply(charge: OnlineCharge, p: MpPayment): Promise<OnlineCharge> {
    const paymentId = String(p.id);
    if (p.external_reference !== chargeReference(charge.id)) return charge;

    if (p.status === 'approved') {
      if (Math.round(Number(p.transaction_amount)) < charge.amount || (p.currency_id && p.currency_id !== 'COP')) {
        this.logger.error(`Cobro ${charge.id}: el pago ${paymentId} no es por el valor del cobro; no se registró`);
        return charge;
      }
      await this.registerPaid(charge, paymentId, p.date_approved ? new Date(p.date_approved) : new Date());
    } else if (p.status === 'refunded' || p.status === 'charged_back') {
      await this.registerRefund(charge.id, paymentId);
    } else {
      await this.prisma.onlineCharge.updateMany({ where: { id: charge.id, status: 'CREATED' }, data: { mpStatus: p.status } });
    }
    return this.prisma.onlineCharge.findUniqueOrThrow({ where: { id: charge.id } });
  }

  private async registerPaid(charge: OnlineCharge, paymentId: string, paidAt: Date) {
    const other = await this.prisma.$transaction(async (tx) => {
      // Un pago tardío de un cobro anulado o vencido también cuenta: el dinero ya le llegó al técnico.
      const { count } = await tx.onlineCharge.updateMany({
        where: { id: charge.id, status: { in: ['CREATED', 'CANCELLED', 'EXPIRED'] } },
        data: { status: 'PAID', mpPaymentId: paymentId, mpStatus: 'approved', paidAt },
      });
      if (!count) {
        await tx.onlineCharge.updateMany({
          where: { id: charge.id, status: 'PAID', NOT: { mpPaymentId: paymentId } },
          data: { duplicatePaymentId: paymentId },
        });
        return null;
      }
      if (charge.fee > 0) {
        const paid = await tx.commissionCharge.updateMany({
          where: { workOrderId: charge.workOrderId, status: 'ACCRUED', invoicedPeriodKey: null },
          data: { status: 'PAID', paidAt, onlineChargeId: charge.id },
        });
        if (!paid.count) {
          this.logger.error(`Cobro ${charge.id}: Mercado Pago descontó ${charge.fee} de comisión, pero esa comisión ya estaba facturada o pagada. Hay que devolverla al técnico ${charge.technicianId}.`);
        }
      }
      await tx.collectionAccount.updateMany({ where: { workOrderId: charge.workOrderId, status: 'ISSUED' }, data: { status: 'PAID', paidAt } });
      // Si después se había abierto otro cobro de la misma orden, sobra.
      return tx.onlineCharge.findFirst({ where: { workOrderId: charge.workOrderId, status: 'CREATED' } });
    });
    if (other?.preferenceId) {
      await this.expireAtProvider(other).then(() => this.close(other.id, 'CANCELLED')).catch(() => undefined);
    }
  }

  private registerRefund(id: string, paymentId: string) {
    return this.prisma.$transaction(async (tx) => {
      const charge = await tx.onlineCharge.findUniqueOrThrow({ where: { id } });
      if (charge.status !== 'PAID') return;
      if (charge.duplicatePaymentId === paymentId) {
        await tx.onlineCharge.update({ where: { id }, data: { duplicatePaymentId: null } });
        return;
      }
      if (charge.mpPaymentId !== paymentId) return;
      if (charge.duplicatePaymentId) {
        // Devolvió el primero de dos pagos: el segundo sigue en pie.
        await tx.onlineCharge.update({ where: { id }, data: { mpPaymentId: charge.duplicatePaymentId, duplicatePaymentId: null } });
        return;
      }
      await tx.onlineCharge.update({ where: { id }, data: { status: 'REFUNDED', mpStatus: 'refunded', refundedAt: new Date(), activeWorkOrderId: null } });
      // Mercado Pago devuelve también la comisión: queda anulada.
      await tx.commissionCharge.updateMany({ where: { onlineChargeId: id, status: 'PAID' }, data: { status: 'WAIVED', paidAt: null } });
      await tx.collectionAccount.updateMany({ where: { workOrderId: charge.workOrderId, status: 'PAID' }, data: { status: 'ISSUED', paidAt: null } });
    });
  }
}

/** Lo que ve el técnico. */
const view = (c: OnlineCharge) => ({
  id: c.id,
  status: c.status,
  amount: c.amount,
  fee: c.fee,
  checkoutUrl: c.status === 'CREATED' ? c.checkoutUrl : null,
  expiresAt: c.expiresAt,
  processing: c.status === 'CREATED' && (c.mpStatus === 'pending' || c.mpStatus === 'in_process'),
  rejected: c.status === 'CREATED' && c.mpStatus === 'rejected',
  paidTwice: !!c.duplicatePaymentId,
  paidAt: c.paidAt,
  refundedAt: c.refundedAt,
});
