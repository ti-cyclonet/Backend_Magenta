import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, WorkOrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ClientsService } from '../clients/clients.service';
import { EquipmentService } from '../equipment/equipment.service';
import { CommissionSchemeSource } from '../commissions/commission-scheme.source';
import { applyMonthlyCap, periodKey } from '../commissions/commission-calc';
import { missingRequiredItems } from '../equipment/equipment-template';
import { Point, editedPoint, pointOf, sameAddress } from '../common/location';
import { assertSameOwner } from '../common/offline';
import { UNASSIGNED, assertOwner, doneBy, isUnassigned, lockActiveMember, roleIn, visibleTo } from '../team/order-access';
import { PAY_SELECT, payAmount, recordPay } from '../technician-pay/pay-rules';
import { Subject } from 'rxjs';
import { partOrderView } from '../parts/part-order-rules';
import { withTimeOf } from '../maintenance-plans/plan-schedule';
import {
  ChangeStatusDto, CompleteWorkOrderDto, CostDto, CreateWorkOrderDto, ListWorkOrdersQuery, UpdateCostDto,
  UpdateWorkOrderDto,
} from './dto/work-order.dto';
import {
  canTransition, costTotal, formatWorkOrderCode, isClosed, periodBounds, profitOf, startOfToday, statusesBefore,
} from './work-order-rules';

/** Margen para la hora del teléfono, que puede ir algo adelantada. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** Lo que se muestra del equipo de trabajo en una orden. */
const TEAM_INCLUDE = {
  technician: { select: { teamName: true, phone: true } },
  assignedTechnician: { select: { id: true, displayName: true, phone: true } },
} satisfies Prisma.WorkOrderInclude;

const overdue = () => ({ status: 'SCHEDULED', scheduledAt: { lt: startOfToday() } }) satisfies Prisma.WorkOrderWhereInput;

/** ¿La edición cambia la hora o la duración de la cita? Quitarle la fecha no: la cita sigue a su hora. */
const movesAppointment = (wo: { scheduledAt: Date | null; durationMinutes: number | null }, dto: UpdateWorkOrderDto) => {
  const at = dto.scheduledAt ? new Date(dto.scheduledAt).getTime() : null;
  if (dto.scheduledAt === null || (at === null && !wo.scheduledAt)) return false;
  return (at !== null && at !== wo.scheduledAt?.getTime()) || (dto.durationMinutes != null && dto.durationMinutes !== wo.durationMinutes);
};

const asObject = (v: Prisma.JsonValue): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

@Injectable()
export class WorkOrdersService {
  /** Id de cada OT de Shotra que se cierra (el puente avisa a Shotra la entrega). */
  readonly shotraCompleted$ = new Subject<string>();
  /** Id de cada OT de Kotiza que se mueve, cancela o termina aquí (el puente se lo cuenta a Kotiza). */
  readonly kotizaChanged$ = new Subject<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: ClientsService,
    private readonly equipment: EquipmentService,
    private readonly schemes: CommissionSchemeSource,
  ) {}

  /**
   * Las propias y las que le asignó su empresa: una sola agenda. Con `assignee`,
   * la empresa ve solo las suyas de un técnico, o las que nadie tiene.
   */
  async list(technicianId: string, query: ListWorkOrdersQuery) {
    const where: Prisma.WorkOrderWhereInput = query.assignee ? doneBy(technicianId, query.assignee) : visibleTo(technicianId);
    // AND: el filtro de sin asignar ya trae su propio estado.
    if (query.status) where.AND = { status: query.status };
    if (query.overdue) Object.assign(where, overdue());
    if (query.clientId) where.clientId = query.clientId;
    if (query.equipmentId) where.equipmentId = query.equipmentId;
    const agenda = Boolean(query.from || query.to);
    if (agenda) {
      where.scheduledAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lt: new Date(query.to) } : {}),
      };
    }
    const list = await this.prisma.workOrder.findMany({
      where,
      orderBy: agenda || query.overdue ? { scheduledAt: 'asc' }
        // Sin asignar: primero lo que está más cerca.
        : query.assignee === UNASSIGNED ? [{ scheduledAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }]
          : { createdAt: 'desc' },
      // La agenda trae el rango completo: un mes de una empresa pasa de 50.
      take: query.take ?? (agenda ? 500 : 50),
      skip: query.skip ?? 0,
      include: {
        client: { select: { id: true, name: true, phone: true, address: true } },
        equipment: { select: { id: true, name: true } },
        ...TEAM_INCLUDE,
      },
    });
    return list.map((wo) => withTeam(wo, technicianId));
  }

  /**
   * OT con cliente, equipo, costos, evidencias, comisión y utilidad. Al
   * técnico asignado no le llegan la utilidad, la comisión, la cuenta de cobro,
   * los costos de otros ni las notas y documentos del cliente.
   */
  async get(technicianId: string, id: string) {
    const wo = await this.prisma.workOrder.findFirst({
      where: { id, ...visibleTo(technicianId) },
      include: {
        client: true,
        equipment: { include: { type: true } },
        costs: { orderBy: { createdAt: 'asc' } },
        evidence: { orderBy: { createdAt: 'asc' } },
        partOrders: { orderBy: { createdAt: 'desc' } },
        commissionCharge: true,
        technicianPay: { select: { ...PAY_SELECT, settlement: { select: { status: true } } } },
        // La cuenta de cobro vigente (las anuladas no).
        collectionAccounts: { where: { status: { not: 'VOIDED' } }, take: 1 },
        ...TEAM_INCLUDE,
      },
    });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    const partOrders = wo.partOrders.map((p) => partOrderView(p, technicianId));
    // El técnico ve cuánto le pagan por la orden, no de dónde sale.
    const technicianPay = wo.technicianPay && {
      amount: payAmount(wo.technicianPay, wo.chargedAmount, wo.costs),
      status: wo.technicianPay.settlement?.status === 'PAID' ? 'PAID' : wo.technicianPay.settlement ? 'SETTLED' : 'PENDING',
    };
    if (roleIn(wo, technicianId) === 'ASSIGNEE') {
      const { id: clientId, name, phone, address, city, latitude, longitude } = wo.client;
      return {
        ...withTeam(wo, technicianId),
        client: { id: clientId, name, phone, address, city, latitude, longitude },
        costs: wo.costs.filter((c) => c.addedById === technicianId),
        partOrders: partOrders.filter((p) => p.mine),
        commissionCharge: null,
        technicianPay,
        collectionAccounts: [],
        totals: null,
      };
    }
    return {
      ...withTeam(wo, technicianId),
      partOrders,
      technicianPay,
      totals: profitOf({
        chargedAmount: wo.chargedAmount,
        costs: wo.costs,
        commissionAmount: wo.commissionCharge?.commissionAmount ?? null,
        technicianPay: wo.technicianPay,
      }),
    };
  }

  /** La OT si es suya o se la asignaron; si no, 404. */
  private async own(technicianId: string, id: string) {
    const wo = await this.prisma.workOrder.findFirst({
      where: { id, ...visibleTo(technicianId) },
      include: {
        equipment: { include: { type: true } },
        technician: { select: { teamName: true } },
        // Fotos ligadas a ítems del checklist (para los ítems "photo" obligatorios)
        evidence: { where: { checklistKey: { not: null } }, select: { checklistKey: true } },
      },
    });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    return wo;
  }

  async create(technicianId: string, dto: CreateWorkOrderDto) {
    if (dto.id) {
      const existing = assertSameOwner(await this.prisma.workOrder.findUnique({ where: { id: dto.id } }), technicianId);
      if (existing) return existing;
    }
    const client = await this.clients.own(technicianId, dto.clientId);
    if (dto.equipmentId) {
      const equipment = await this.equipment.own(technicianId, dto.equipmentId);
      if (equipment.clientId !== client.id) throw new BadRequestException('El equipo no es de ese cliente');
    }

    try {
      return await this.createWithCode(technicianId, dto, client);
    } catch (err) {
      // El mismo id llegó dos veces a la vez (reenvío sin conexión): se
      // revierte el consecutivo y se devuelve la OT que quedó.
      if (dto.id && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await this.prisma.workOrder.findUnique({ where: { id: dto.id } });
        if (existing) return assertSameOwner(existing, technicianId)!;
      }
      throw err;
    }
  }

  private createWithCode(
    technicianId: string,
    dto: CreateWorkOrderDto,
    client: { id: string; address: string | null; latitude: number | null; longitude: number | null },
    extra: Partial<Prisma.WorkOrderUncheckedCreateInput> = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      // UPDATE ... RETURNING: dos OT creadas a la vez reciben consecutivos distintos.
      const account = await tx.technician.update({
        where: { id: technicianId },
        data: { workOrderSeq: { increment: 1 } },
        select: { accountNumber: true, workOrderSeq: true },
      });
      if (dto.assignedTechnicianId) await lockActiveMember(tx, technicianId, dto.assignedTechnicianId);
      return tx.workOrder.create({
        data: {
          id: dto.id,
          code: formatWorkOrderCode(account.accountNumber, account.workOrderSeq),
          technicianId,
          clientId: client.id,
          equipmentId: dto.equipmentId,
          kind: dto.kind,
          title: dto.title,
          description: dto.description,
          scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : undefined,
          durationMinutes: dto.durationMinutes,
          address: dto.address ?? client.address,
          ...orderPoint(dto, client),
          assignedTechnicianId: dto.assignedTechnicianId,
          agreedAmount: dto.agreedAmount,
          ...extra,
        },
      });
    });
  }

  /**
   * OT de un mantenimiento recurrente (la llama el plan): preventiva, con el
   * equipo y el técnico fijo, a la fecha del plan. Una por plan y fecha: si ya
   * existe, false. Si el técnico ya no está en el equipo, nace sin asignar.
   */
  async createFromPlan(
    technicianId: string,
    equipment: { id: string; client: { id: string; address: string | null; latitude: number | null; longitude: number | null } },
    plan: { planId: string; dueAt: Date; title: string; durationMinutes: number | null; assignedTechnicianId?: string | null },
  ): Promise<boolean> {
    const found = await this.prisma.workOrder.findUnique({
      where: { maintenancePlanId_planDueAt: { maintenancePlanId: plan.planId, planDueAt: plan.dueAt } },
    });
    if (found) return false;
    try {
      await this.createWithCode(
        technicianId,
        {
          clientId: equipment.client.id,
          equipmentId: equipment.id,
          kind: 'PREVENTIVE',
          title: plan.title.slice(0, 160),
          scheduledAt: plan.dueAt.toISOString(),
          durationMinutes: plan.durationMinutes ?? undefined,
          assignedTechnicianId: plan.assignedTechnicianId ?? undefined,
        },
        equipment.client,
        { maintenancePlanId: plan.planId, planDueAt: plan.dueAt },
      );
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
      // El mantenimiento no se pierde porque el técnico se haya retirado.
      if (err instanceof ConflictException && plan.assignedTechnicianId) {
        return this.createFromPlan(technicianId, equipment, { ...plan, assignedTechnicianId: null });
      }
      throw err;
    }
  }

  /**
   * OT de un contrato firmado en Shotra (la llama el puente). Una por
   * contrato: si llega dos veces, se devuelve la que ya existe.
   */
  async createFromShotra(
    technicianId: string,
    client: { id: string; address: string | null; latitude: number | null; longitude: number | null },
    dto: CreateWorkOrderDto,
    shotra: { contractId: string; code: string; agreedPrice: number; currency?: string },
  ) {
    const found = await this.prisma.workOrder.findUnique({ where: { shotraContractId: shotra.contractId } });
    if (found) return { workOrder: found, created: false };
    try {
      const workOrder = await this.createWithCode(technicianId, dto, client, {
        source: 'SHOTRA',
        shotraContractId: shotra.contractId,
        shotraContractCode: shotra.code,
        shotraAgreedPrice: shotra.agreedPrice,
        currency: shotra.currency || 'COP',
      });
      return { workOrder, created: true };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const again = await this.prisma.workOrder.findUnique({ where: { shotraContractId: shotra.contractId } });
        if (again) return { workOrder: again, created: false };
      }
      throw err;
    }
  }

  /** OT de una cita confirmada en Kotiza (la llama el puente). Una por cita. */
  async createFromKotiza(
    technicianId: string,
    client: { id: string; address: string | null; latitude: number | null; longitude: number | null },
    dto: CreateWorkOrderDto,
    kotiza: { citaId: string; business: string },
  ) {
    try {
      const workOrder = await this.createWithCode(technicianId, dto, client, { kotizaCitaId: kotiza.citaId, kotizaBusiness: kotiza.business });
      return { workOrder, created: true };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const again = await this.prisma.workOrder.findUnique({ where: { kotizaCitaId: kotiza.citaId } });
        if (again) return { workOrder: again, created: false };
      }
      throw err;
    }
  }

  async update(technicianId: string, id: string, dto: UpdateWorkOrderDto) {
    const wo = await this.own(technicianId, id);
    if (isClosed(wo.status)) throw new ConflictException('La OT ya está cerrada y no se puede cambiar');
    const { scheduledAt, checklist, latitude, longitude, ...rest } = dto;
    if (roleIn(wo, technicianId) === 'ASSIGNEE') {
      // El técnico asignado guarda su avance; lo demás lo decide la empresa.
      const { findings, recommendations, ...others } = rest;
      if (scheduledAt !== undefined || [...Object.values(others), latitude, longitude].some((v) => v !== undefined)) {
        assertOwner(wo, technicianId, 'cambiar los datos de la orden');
      }
    }
    const toKotiza = !!wo.kotizaCitaId && movesAppointment(wo, dto);
    // Condicional: si la reasignaron o la cerraron en el medio, no se pisa.
    const { count } = await this.prisma.workOrder.updateMany({
      where: { id, ...visibleTo(technicianId), status: wo.status },
      data: {
        ...rest,
        ...editedPoint(dto, wo.address),
        ...(scheduledAt === undefined ? {} : { scheduledAt: scheduledAt ? new Date(scheduledAt) : null }),
        ...(checklist ? { checklist: { ...asObject(wo.checklist), ...checklist } as Prisma.InputJsonValue } : {}),
        ...(toKotiza ? { kotizaPending: true } : {}),
      },
    });
    if (count === 0) throw new ConflictException('La OT cambió mientras tanto; vuelva a cargarla');
    if (toKotiza) this.kotizaChanged$.next(id);
    return this.get(technicianId, id);
  }

  /** La empresa asigna la orden a un técnico de su equipo, la reasigna o la deja sin asignar. */
  async assign(technicianId: string, id: string, toId: string | null) {
    const wo = await this.own(technicianId, id);
    assertOwner(wo, technicianId, 'asignar la orden');
    if (isClosed(wo.status)) throw new ConflictException('La OT ya está cerrada y no se puede reasignar');
    // En Shotra el cliente contrató a una persona concreta.
    if (wo.source === 'SHOTRA' && toId) throw new ConflictException('Una orden de Shotra no se puede asignar a otro técnico');
    await this.prisma.$transaction(async (tx) => {
      if (toId) await lockActiveMember(tx, technicianId, toId);
      const { count } = await tx.workOrder.updateMany({
        where: { id, technicianId, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } },
        data: { assignedTechnicianId: toId },
      });
      if (count === 0) throw new ConflictException('La OT cambió de estado mientras tanto; vuelva a cargarla');
    });
    return this.get(technicianId, id);
  }

  /** Iniciar, poner en espera o cancelar. Repetir el mismo cambio no falla (reenvío sin conexión). */
  async changeStatus(technicianId: string, id: string, dto: ChangeStatusDto) {
    const wo = await this.own(technicianId, id);
    const to = dto.status as WorkOrderStatus;
    if (to === 'CANCELLED') assertOwner(wo, technicianId, 'cancelar la orden');
    if (wo.status === to) return this.get(technicianId, id);
    if (!canTransition(wo.status, to)) {
      throw new ConflictException(`No se puede pasar de ${wo.status} a ${to}`);
    }
    if (to === 'CANCELLED' && !dto.reason?.trim()) {
      throw new BadRequestException('Indique el motivo de la cancelación');
    }

    const now = new Date();
    // Sin conexión, el cambio llega después: vale la hora del teléfono (no en el futuro).
    const at = dto.at ? new Date(dto.at) : now;
    if (at.getTime() > now.getTime() + CLOCK_SKEW_MS) {
      throw new BadRequestException('La hora del cambio no puede estar en el futuro');
    }
    const data: Prisma.WorkOrderUpdateManyMutationInput = { status: to };
    if (to === 'IN_PROGRESS' && !wo.startedAt) data.startedAt = at;
    if (to === 'CANCELLED') Object.assign(data, { cancelledAt: now, cancelReason: dto.reason!.trim() });
    const toKotiza = !!wo.kotizaCitaId && to === 'CANCELLED';
    if (toKotiza) data.kotizaPending = true;

    // Condicional: si otra petición cambió el estado en el medio, no se pisa.
    const { count } = await this.prisma.workOrder.updateMany({
      where: { id, ...visibleTo(technicianId), status: { in: statusesBefore(to) } },
      data,
    });
    if (count === 0) throw new ConflictException('La OT cambió de estado mientras tanto; vuelva a cargarla');
    if (toKotiza) this.kotizaChanged$.next(id);
    if (to === 'IN_PROGRESS') await this.takeIfUnassigned(this.prisma, wo, technicianId);
    return this.get(technicianId, id);
  }

  /**
   * Tope mensual por técnico: lo que suma en el mes quien hizo la orden dentro
   * de esa cuenta. El bloqueo evita que dos cierres a la vez lo pasen.
   */
  private async capped(tx: Prisma.TransactionClient, id: string, fee: number, period: string, cap: number | null) {
    if (cap == null) return applyMonthlyCap(fee, 0, null);
    const { technicianId, assignedTechnicianId } = await tx.workOrder.findUniqueOrThrow({
      where: { id }, select: { technicianId: true, assignedTechnicianId: true },
    });
    const who = assignedTechnicianId ?? technicianId;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`comision:${technicianId}:${who}:${period}`}))`;
    const { _sum } = await tx.commissionCharge.aggregate({
      where: { technicianId, periodKey: period, status: { not: 'WAIVED' }, workOrder: doneBy(technicianId, who) },
      _sum: { commissionAmount: true },
    });
    return applyMonthlyCap(fee, _sum.commissionAmount ?? 0, cap);
  }

  /** La empresa inicia o termina una orden que nadie tenía: queda a su nombre. */
  private async takeIfUnassigned(
    tx: Prisma.TransactionClient,
    wo: { id: string; technicianId: string; assignedTechnicianId: string | null; source: string; technician?: { teamName: string | null } | null },
    technicianId: string,
  ) {
    if (!wo.technician?.teamName || wo.assignedTechnicianId || wo.source !== 'DIRECT' || roleIn(wo, technicianId) !== 'OWNER') return;
    await tx.workOrder.updateMany({
      where: { id: wo.id, technicianId, assignedTechnicianId: null },
      data: { assignedTechnicianId: technicianId },
    });
  }

  /**
   * Cierre de la OT. Aquí, y solo aquí, se devenga la comisión de Magenta,
   * con el esquema vigente en Authoriza para el mes del cierre (hora del
   * servidor, para que el teléfono no pueda llevarla a otro mes). Cerrar dos
   * veces devuelve la OT ya cerrada, sin un segundo cargo.
   */
  async complete(technicianId: string, id: string, dto: CompleteWorkOrderDto) {
    const wo = await this.own(technicianId, id);
    if (wo.status === 'COMPLETED') return this.get(technicianId, id);
    if (!canTransition(wo.status, 'COMPLETED')) {
      throw new ConflictException(`No se puede cerrar una OT en estado ${wo.status}`);
    }

    const now = new Date();
    const completedAt = dto.completedAt ? new Date(dto.completedAt) : now;
    if (completedAt.getTime() > now.getTime() + CLOCK_SKEW_MS) {
      throw new BadRequestException('La hora de cierre no puede estar en el futuro');
    }

    const checklist = { ...asObject(wo.checklist), ...(dto.checklist ?? {}) };
    const photoKeys = (wo.evidence ?? []).map((e) => e.checklistKey as string);
    const missing = missingRequiredItems(wo.equipment?.type.checklist, checklist, photoKeys);
    if (missing.length) {
      throw new BadRequestException(`Faltan ítems obligatorios del checklist: ${missing.join(', ')}`);
    }

    // En una OT de Shotra el valor es el acordado allá, no el que escriba el técnico.
    // Si la empresa fijó el valor, el técnico asignado no lo cambia.
    const fixed = wo.source === 'SHOTRA' ? wo.shotraAgreedPrice
      : roleIn(wo, technicianId) === 'ASSIGNEE' ? wo.agreedAmount : null;
    const chargedAmount = fixed ?? dto.chargedAmount;
    const period = periodKey(now);
    const commission = await this.schemes.commissionFor(chargedAmount, period);
    const cap = commission ? await this.schemes.monthlyCap(period) : null;

    const closed = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.workOrder.updateMany({
        where: { id, ...visibleTo(technicianId), status: { in: statusesBefore('COMPLETED') } },
        data: {
          status: 'COMPLETED',
          completedAt,
          startedAt: wo.startedAt ?? completedAt,
          chargedAmount,
          checklist: checklist as Prisma.InputJsonValue,
          findings: dto.findings ?? wo.findings,
          recommendations: dto.recommendations ?? wo.recommendations,
          signedByName: dto.signedByName ?? wo.signedByName,
          ...(wo.kotizaCitaId ? { kotizaPending: true } : {}),
        },
      });
      if (count === 0) return false;
      await this.takeIfUnassigned(tx, wo, technicianId);
      await recordPay(tx, id);

      if (commission && commission.commissionAmount > 0) {
        const { amount, uncappedAmount } = await this.capped(tx, id, commission.commissionAmount, period, cap);
        await tx.commissionCharge.create({
          data: {
            workOrderId: id,
            // Paga el dueño de la orden (la empresa), no quien la termina.
            technicianId: wo.technicianId,
            source: wo.source,
            grossAmount: chargedAmount,
            ratePercent: commission.ratePercent,
            commissionAmount: amount,
            uncappedAmount,
            // El tope la dejó en cero: queda el registro, pero no se factura.
            ...(amount === 0 ? { status: 'WAIVED' as const } : {}),
            currency: wo.currency,
            periodKey: period,
          },
        });
      }

      if (wo.equipment) {
        const last = wo.equipment.lastMaintenanceAt;
        await tx.equipment.update({
          where: { id: wo.equipment.id },
          data: {
            ...(!last || last < completedAt ? { lastMaintenanceAt: completedAt } : {}),
            ...(dto.equipmentStatus ? { status: dto.equipmentStatus } : {}),
            ...(dto.nextMaintenanceAt ? { nextMaintenanceAt: new Date(dto.nextMaintenanceAt) } : {}),
          },
        });
        // Si el equipo tiene mantenimiento recurrente, el plan sigue la fecha que eligió el técnico (con su hora).
        if (dto.nextMaintenanceAt) {
          const plan = await tx.maintenancePlan.findUnique({ where: { equipmentId: wo.equipment.id } });
          if (plan?.active) {
            await tx.maintenancePlan.update({
              where: { id: plan.id },
              data: { nextDueAt: withTimeOf(new Date(dto.nextMaintenanceAt), plan.nextDueAt) },
            });
          }
        }
      }
      return true;
    });

    if (!closed) {
      // Otra petición la cerró o la canceló en el medio.
      const current = await this.own(technicianId, id);
      if (current.status !== 'COMPLETED') {
        throw new ConflictException('La OT cambió de estado mientras tanto; vuelva a cargarla');
      }
    } else if (wo.source === 'SHOTRA') {
      this.shotraCompleted$.next(id);
    } else if (wo.kotizaCitaId) {
      this.kotizaChanged$.next(id);
    }
    return this.get(technicianId, id);
  }

  // ─── Costos ────────────────────────────────────────────────────────────────
  // Se pueden registrar también después del cierre (el repuesto se paga luego);
  // no en una OT cancelada.

  private async openForCosts(technicianId: string, workOrderId: string) {
    const wo = await this.own(technicianId, workOrderId);
    if (wo.status === 'CANCELLED') throw new ConflictException('La OT está cancelada');
    return wo;
  }

  async addCost(technicianId: string, workOrderId: string, dto: CostDto) {
    await this.openForCosts(technicianId, workOrderId);
    if (dto.id) {
      const existing = await this.prisma.workOrderCost.findUnique({ where: { id: dto.id } });
      if (existing) {
        if (existing.workOrderId !== workOrderId) throw new ConflictException('Ese id ya está en uso');
        return existing;
      }
    }
    const quantity = dto.quantity ?? 1;
    return this.prisma.workOrderCost.create({
      data: {
        id: dto.id,
        workOrderId,
        kind: dto.kind,
        description: dto.description,
        quantity,
        unitCost: dto.unitCost,
        total: costTotal(quantity, dto.unitCost),
        addedById: technicianId,
      },
    });
  }

  /** El dueño cambia cualquier costo; el técnico asignado, solo los que él agregó. */
  private costOf(wo: { id: string; technicianId: string }, technicianId: string, costId: string) {
    return { id: costId, workOrderId: wo.id, ...(roleIn(wo, technicianId) === 'ASSIGNEE' ? { addedById: technicianId } : {}) };
  }

  async updateCost(technicianId: string, workOrderId: string, costId: string, dto: UpdateCostDto) {
    const wo = await this.openForCosts(technicianId, workOrderId);
    const cost = await this.prisma.workOrderCost.findFirst({ where: this.costOf(wo, technicianId, costId) });
    if (!cost) throw new NotFoundException('Costo no encontrado');
    const quantity = dto.quantity ?? cost.quantity;
    const unitCost = dto.unitCost ?? cost.unitCost;
    return this.prisma.workOrderCost.update({
      where: { id: costId },
      data: { ...dto, quantity, unitCost, total: costTotal(quantity, unitCost) },
    });
  }

  async removeCost(technicianId: string, workOrderId: string, costId: string) {
    const wo = await this.openForCosts(technicianId, workOrderId);
    // Repetir el borrado (reenvío sin conexión) no falla.
    const { count } = await this.prisma.workOrderCost.deleteMany({ where: this.costOf(wo, technicianId, costId) });
    return { deleted: count > 0 };
  }

  // ─── Resumen del mes ───────────────────────────────────────────────────────

  /** OT cerradas en el mes (hora de Colombia): ingresos, costos, comisión y utilidad. */
  async summary(technicianId: string, period: string) {
    const { from, to } = periodBounds(period);
    const [completed, open, unassigned, late] = await Promise.all([
      this.prisma.workOrder.findMany({
        where: { technicianId, status: 'COMPLETED', completedAt: { gte: from, lt: to } },
        select: {
          chargedAmount: true,
          costs: { select: { total: true } },
          commissionCharge: { select: { commissionAmount: true } },
          technicianPay: { select: PAY_SELECT },
        },
      }),
      this.prisma.workOrder.count({
        where: { technicianId, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } },
      }),
      this.prisma.workOrder.count({ where: { ...doneBy(technicianId, UNASSIGNED), technician: { teamName: { not: null } } } }),
      this.prisma.workOrder.count({ where: { ...visibleTo(technicianId), ...overdue() } }),
    ]);

    const totals = completed
      .map((wo) => profitOf({
        chargedAmount: wo.chargedAmount,
        costs: wo.costs,
        commissionAmount: wo.commissionCharge?.commissionAmount ?? null,
        technicianPay: wo.technicianPay,
      }))
      .reduce(
        (acc, t) => ({
          revenue: acc.revenue + t.revenue,
          costs: acc.costs + t.costs,
          commission: acc.commission + t.commission,
          technicianPay: acc.technicianPay + t.technicianPay,
          profit: acc.profit + t.profit,
        }),
        { revenue: 0, costs: 0, commission: 0, technicianPay: 0, profit: 0 },
      );
    const round = (v: number) => Math.round(v * 100) / 100;
    return {
      period,
      completedCount: completed.length,
      openCount: open,
      // Solo las empresas: órdenes abiertas que nadie tiene.
      unassignedCount: unassigned,
      // Programadas para un día anterior y sin iniciar (las suyas y las que le asignaron).
      overdueCount: late,
      revenue: round(totals.revenue),
      costs: round(totals.costs),
      commission: round(totals.commission),
      technicianPay: round(totals.technicianPay),
      profit: round(totals.profit),
    };
  }
}

/** Papel de quien consulta y nombre de la empresa, para mostrarlos en la orden. */
function withTeam<T extends { technicianId: string; assignedTechnicianId: string | null; source: string; status: string; technician?: { teamName: string | null; phone: string | null } | null }>(wo: T, technicianId: string) {
  const { technician, ...rest } = wo;
  const role = roleIn(wo, technicianId);
  const unassigned = role === 'OWNER' && !!technician?.teamName && isUnassigned(wo);
  return { ...rest, role, unassigned, company: role === 'ASSIGNEE' ? { name: technician?.teamName ?? null, phone: technician?.phone ?? null } : null };
}

/** El punto de la orden: el que se marcó; si va a la dirección del cliente, el de él; si va a otra, ninguno. */
function orderPoint(dto: { address?: string; latitude?: number | null; longitude?: number | null }, client: Point & { address: string | null }): Point {
  const own = pointOf(dto);
  return own.latitude == null && (!dto.address || sameAddress(dto.address, client.address)) ? pointOf(client) : own;
}
