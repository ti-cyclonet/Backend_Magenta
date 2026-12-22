import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_SELECT, payAmount } from './pay-rules';
import { CreateSettlementDto, MAX_ORDERS, PayRateDto, SettlementPaidDto } from './technician-pay.dto';

const RECENT = 50;

const PAY_ORDER = {
  ...PAY_SELECT,
  workOrderId: true,
  technicianId: true,
  workOrder: { select: { code: true, title: true, completedAt: true, chargedAmount: true, costs: { select: { total: true } } } },
} satisfies Prisma.TechnicianPaySelect;
type PayOrder = Prisma.TechnicianPayGetPayload<{ select: typeof PAY_ORDER }>;

const SETTLEMENT = {
  id: true, number: true, technicianId: true, companyId: true, ordersTotal: true, adjustment: true, adjustmentNote: true,
  total: true, status: true, createdAt: true, paidAt: true, paymentReference: true, _count: { select: { pays: true } },
} satisfies Prisma.TechnicianSettlementSelect;
type Settlement = Prisma.TechnicianSettlementGetPayload<{ select: typeof SETTLEMENT }>;

const rateOf = (r: { payRateType: any; payRateBase: any; payRateValue: number | null }) =>
  r.payRateType ? { type: r.payRateType, base: r.payRateBase, value: r.payRateValue } : null;

/** Lo que ven la empresa y el técnico: sin cliente ni costos. */
const orderView = (p: PayOrder) => ({
  workOrderId: p.workOrderId,
  code: p.workOrder.code,
  title: p.workOrder.title,
  completedAt: p.workOrder.completedAt,
  chargedAmount: p.workOrder.chargedAmount,
  rate: p.rateType ? { type: p.rateType, base: p.rateBase, value: p.rateValue } : null,
  custom: p.customAmount !== null,
  amount: payAmount(p, p.workOrder.chargedAmount, p.workOrder.costs),
});

const settlementView = ({ _count, companyId: _company, ...s }: Settlement) => ({ ...s, orders: _count.pays });

/**
 * Pago de una empresa a sus técnicos: tarifas, órdenes por liquidar y
 * liquidaciones. Magenta calcula y lleva la cuenta; no mueve dinero.
 * Ver docs/PAGO_TECNICOS.md.
 */
@Injectable()
export class TechnicianPayService {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Empresa ───────────────────────────────────────────────────────────────

  async overview(companyId: string) {
    const [me, members, pending, unpaid] = await Promise.all([
      this.prisma.technician.findUniqueOrThrow({ where: { id: companyId }, select: { payRateType: true, payRateBase: true, payRateValue: true } }),
      this.prisma.teamMember.findMany({
        where: { companyId },
        orderBy: { joinedAt: 'asc' },
        select: { status: true, payRateType: true, payRateBase: true, payRateValue: true, technician: { select: { id: true, displayName: true } } },
      }),
      this.prisma.technicianPay.findMany({ where: { companyId, settlementId: null }, select: PAY_ORDER }),
      this.prisma.technicianSettlement.groupBy({ by: ['technicianId'], where: { companyId, status: 'PENDING' }, _sum: { total: true }, _count: true }),
    ]);
    const unpaidBy = new Map(unpaid.map((u) => [u.technicianId, u]));
    const technicians = members.map((m) => {
      const mine = pending.filter((p) => p.technicianId === m.technician.id).map(orderView);
      const u = unpaidBy.get(m.technician.id);
      return {
        ...m.technician,
        active: m.status === 'ACTIVE',
        rate: rateOf(m),
        pendingOrders: mine.length,
        pendingAmount: mine.reduce((sum, o) => sum + (o.amount ?? 0), 0),
        withoutRate: mine.filter((o) => o.amount === null).length,
        unpaidSettlements: u?._count ?? 0,
        unpaidAmount: u?._sum.total ?? 0,
      };
    });
    return {
      rate: rateOf(me),
      // Quien se retiró sale solo mientras se le deba algo.
      technicians: technicians.filter((t) => t.active || t.pendingOrders || t.unpaidSettlements),
    };
  }

  async technician(companyId: string, technicianId: string) {
    const member = await this.member(companyId, technicianId);
    const where = { companyId, technicianId };
    const [company, orders, settlements] = await Promise.all([
      this.prisma.technician.findUniqueOrThrow({ where: { id: companyId }, select: { payRateType: true, payRateBase: true, payRateValue: true } }),
      this.pending(where),
      this.settlements(where),
    ]);
    return {
      ...member.technician,
      active: member.status === 'ACTIVE',
      rate: rateOf(member),
      generalRate: rateOf(company),
      orders,
      settlements: settlements.map(settlementView),
    };
  }

  private async member(companyId: string, technicianId: string) {
    const member = await this.prisma.teamMember.findUnique({
      where: { companyId_technicianId: { companyId, technicianId } },
      include: { technician: { select: { id: true, displayName: true, phone: true } } },
    });
    if (!member) throw new NotFoundException('Ese técnico no es de su equipo de trabajo');
    return member;
  }

  private async pending(where: Prisma.TechnicianPayWhereInput) {
    const list = await this.prisma.technicianPay.findMany({
      where: { ...where, settlementId: null },
      orderBy: { workOrder: { completedAt: 'asc' } },
      take: MAX_ORDERS,
      select: PAY_ORDER,
    });
    return list.map(orderView);
  }

  private settlements(where: Prisma.TechnicianSettlementWhereInput) {
    return this.prisma.technicianSettlement.findMany({
      where: { ...where, status: { not: 'VOIDED' } }, orderBy: { createdAt: 'desc' }, take: RECENT, select: SETTLEMENT,
    });
  }

  private rateData(dto: PayRateDto) {
    if (dto.type === null) return { payRateType: null, payRateBase: 'CHARGED' as const, payRateValue: null };
    if (dto.type === 'PERCENT' && dto.value! > 100) throw new BadRequestException('El porcentaje no puede pasar de 100');
    return { payRateType: dto.type, payRateBase: dto.type === 'PERCENT' ? dto.base ?? 'CHARGED' as const : 'CHARGED' as const, payRateValue: dto.value! };
  }

  /** Tarifa general. Las órdenes ya terminadas que no tenían ninguna toman esta. */
  async setRate(companyId: string, dto: PayRateDto) {
    const data = this.rateData(dto);
    await this.prisma.$transaction(async (tx) => {
      await tx.technician.update({ where: { id: companyId }, data });
      const own = await tx.teamMember.findMany({ where: { companyId, payRateType: { not: null } }, select: { technicianId: true } });
      await this.fillMissing(tx, { companyId, technicianId: { notIn: own.map((m) => m.technicianId) } }, data);
    });
    return this.overview(companyId);
  }

  /** Tarifa propia de un técnico; null = usa la general. */
  async setTechnicianRate(companyId: string, technicianId: string, dto: PayRateDto) {
    const data = this.rateData(dto);
    await this.member(companyId, technicianId);
    await this.prisma.$transaction(async (tx) => {
      await tx.teamMember.update({ where: { companyId_technicianId: { companyId, technicianId } }, data });
      await this.fillMissing(tx, { companyId, technicianId }, data);
    });
    return this.technician(companyId, technicianId);
  }

  private async fillMissing(tx: Prisma.TransactionClient, where: Prisma.TechnicianPayWhereInput, rate: ReturnType<TechnicianPayService['rateData']>) {
    if (!rate.payRateType) return;
    await tx.technicianPay.updateMany({
      where: { ...where, settlementId: null, rateType: null },
      data: { rateType: rate.payRateType, rateBase: rate.payRateBase, rateValue: rate.payRateValue },
    });
  }

  /** Valor especial para una orden (o null para volver a la tarifa). */
  async setAmount(companyId: string, workOrderId: string, amount: number | null) {
    const pay = await this.prisma.technicianPay.findFirst({ where: { workOrderId, companyId } });
    if (!pay) throw new NotFoundException('Esa orden no tiene pago a un técnico');
    const { count } = await this.prisma.technicianPay.updateMany({ where: { workOrderId, companyId, settlementId: null }, data: { customAmount: amount } });
    if (!count) throw new ConflictException('Esa orden ya está en una liquidación. Anúlela para cambiar el valor.');
    return this.technician(companyId, pay.technicianId);
  }

  /** Junta órdenes terminadas en una liquidación y congela sus valores. */
  async settle(companyId: string, dto: CreateSettlementDto) {
    const adjustment = dto.adjustment ?? 0;
    if (adjustment !== 0 && !dto.adjustmentNote) throw new BadRequestException('Escriba el motivo del ajuste');
    await this.prisma.$transaction(async (tx) => {
      // Bloquea la cuenta de la empresa: dos liquidaciones no toman la misma orden.
      const { settlementSeq } = await tx.technician.update({
        where: { id: companyId }, data: { settlementSeq: { increment: 1 } }, select: { settlementSeq: true },
      });
      const existing = await tx.technicianSettlement.findUnique({ where: { id: dto.id } });
      if (existing) {
        if (existing.companyId !== companyId) throw new ConflictException('Ese id ya está en uso');
        await tx.technician.update({ where: { id: companyId }, data: { settlementSeq: { decrement: 1 } } });
        return;
      }
      const pays = await tx.technicianPay.findMany({
        where: { companyId, technicianId: dto.technicianId, settlementId: null, workOrderId: { in: dto.workOrderIds } }, select: PAY_ORDER,
      });
      if (pays.length !== dto.workOrderIds.length) throw new ConflictException('Alguna orden ya se liquidó. Vuelva a cargar la lista.');
      const amounts = pays.map((p) => ({ id: p.workOrderId, code: p.workOrder.code, amount: payAmount(p, p.workOrder.chargedAmount, p.workOrder.costs) }));
      const missing = amounts.find((a) => a.amount === null);
      if (missing) throw new ConflictException(`La orden ${missing.code} no tiene tarifa. Defínala antes de liquidar.`);
      const ordersTotal = amounts.reduce((sum, a) => sum + a.amount!, 0);
      const total = ordersTotal + adjustment;
      if (total < 0) throw new BadRequestException('El descuento no puede ser mayor que el pago');
      if (total !== dto.expectedTotal) throw new ConflictException('Los valores cambiaron mientras tanto. Revise la lista y liquide de nuevo.');
      await tx.technicianSettlement.create({
        data: {
          id: dto.id, companyId, technicianId: dto.technicianId, number: settlementSeq, ordersTotal, adjustment,
          adjustmentNote: adjustment !== 0 ? dto.adjustmentNote : null, total,
        },
      });
      for (const a of amounts) {
        await tx.technicianPay.update({ where: { workOrderId: a.id }, data: { settlementId: dto.id, amount: a.amount } });
      }
    }, { timeout: 20_000 });
    return this.settlement(companyId, dto.id);
  }

  /** Una liquidación con sus órdenes: la ven la empresa y su técnico. */
  async settlement(viewerId: string, id: string) {
    const s = await this.prisma.technicianSettlement.findFirst({
      where: { id, OR: [{ companyId: viewerId }, { technicianId: viewerId }], status: { not: 'VOIDED' } },
      select: {
        ...SETTLEMENT,
        company: { select: { teamName: true, displayName: true } },
        technician: { select: { displayName: true, phone: true } },
        pays: { select: PAY_ORDER, orderBy: { workOrder: { completedAt: 'asc' } } },
      },
    });
    if (!s) throw new NotFoundException('Esa liquidación no existe o la empresa la anuló');
    const { company, technician, pays, ...rest } = s;
    return {
      ...settlementView(rest),
      role: s.companyId === viewerId ? 'COMPANY' as const : 'TECHNICIAN' as const,
      companyName: company.teamName ?? company.displayName,
      technician,
      items: pays.map(orderView),
    };
  }

  async markPaid(companyId: string, id: string, dto: SettlementPaidDto) {
    await this.prisma.technicianSettlement.updateMany({
      where: { id, companyId, status: dto.paid ? 'PENDING' : 'PAID' },
      data: dto.paid
        ? { status: 'PAID', paidAt: new Date(), paymentReference: dto.reference || null }
        : { status: 'PENDING', paidAt: null, paymentReference: null },
    });
    const s = await this.settlement(companyId, id);
    if (s.role !== 'COMPANY') throw new NotFoundException('Liquidación no encontrada');
    return s;
  }

  /** Anula una liquidación sin pagar: sus órdenes vuelven a quedar por liquidar. */
  async void(companyId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.technicianSettlement.updateMany({
        where: { id, companyId, status: 'PENDING' }, data: { status: 'VOIDED', voidedAt: new Date() },
      });
      if (!count) {
        const s = await tx.technicianSettlement.findFirst({ where: { id, companyId } });
        if (!s) throw new NotFoundException('Liquidación no encontrada');
        if (s.status === 'PAID') throw new ConflictException('Esta liquidación está pagada. Márquela como no pagada antes de anularla.');
        return; // ya estaba anulada
      }
      await tx.technicianPay.updateMany({ where: { settlementId: id }, data: { settlementId: null, amount: null } });
    });
    return { voided: true };
  }

  // ─── Técnico ───────────────────────────────────────────────────────────────

  /** Lo que le pagan sus empresas, también las anteriores. */
  async mine(technicianId: string) {
    const companySelect = { id: true, teamName: true, displayName: true, payRateType: true, payRateBase: true, payRateValue: true } as const;
    const [memberships, orders, settlements] = await Promise.all([
      this.prisma.teamMember.findMany({ where: { technicianId }, orderBy: { joinedAt: 'desc' }, include: { company: { select: companySelect } } }),
      this.prisma.technicianPay.findMany({
        where: { technicianId, settlementId: null }, orderBy: { workOrder: { completedAt: 'desc' } }, take: MAX_ORDERS,
        select: { ...PAY_ORDER, companyId: true },
      }),
      this.settlements({ technicianId }),
    ]);
    return memberships
      .map((m) => ({
        name: m.company.teamName ?? m.company.displayName,
        active: m.status === 'ACTIVE',
        rate: rateOf(m) ?? rateOf(m.company),
        orders: orders.filter((o) => o.companyId === m.companyId).map(orderView),
        settlements: settlements.filter((s) => s.companyId === m.companyId).map(settlementView),
      }))
      .filter((c) => c.active || c.orders.length || c.settlements.length);
  }
}
