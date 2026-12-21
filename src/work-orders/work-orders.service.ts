import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, WorkOrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ClientsService } from '../clients/clients.service';
import { EquipmentService } from '../equipment/equipment.service';
import { CommissionSchemeSource } from '../commissions/commission-scheme.source';
import { periodKey } from '../commissions/commission-calc';
import { missingRequiredItems } from '../equipment/equipment-template';
import { assertSameOwner } from '../common/offline';
import { Subject } from 'rxjs';
import { withTimeOf } from '../maintenance-plans/plan-schedule';
import {
  ChangeStatusDto, CompleteWorkOrderDto, CostDto, CreateWorkOrderDto, ListWorkOrdersQuery, UpdateCostDto,
  UpdateWorkOrderDto,
} from './dto/work-order.dto';
import {
  canTransition, costTotal, formatWorkOrderCode, isClosed, periodBounds, profitOf, statusesBefore,
} from './work-order-rules';

/** Margen para la hora del teléfono, que puede ir algo adelantada. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const asObject = (v: Prisma.JsonValue): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

@Injectable()
export class WorkOrdersService {
  /** Id de cada OT de Shotra que se cierra (el puente avisa a Shotra la entrega). */
  readonly shotraCompleted$ = new Subject<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: ClientsService,
    private readonly equipment: EquipmentService,
    private readonly schemes: CommissionSchemeSource,
  ) {}

  list(technicianId: string, query: ListWorkOrdersQuery) {
    const where: Prisma.WorkOrderWhereInput = { technicianId };
    if (query.status) where.status = query.status;
    if (query.clientId) where.clientId = query.clientId;
    if (query.equipmentId) where.equipmentId = query.equipmentId;
    const agenda = Boolean(query.from || query.to);
    if (agenda) {
      where.scheduledAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lt: new Date(query.to) } : {}),
      };
    }
    return this.prisma.workOrder.findMany({
      where,
      orderBy: agenda ? { scheduledAt: 'asc' } : { createdAt: 'desc' },
      take: query.take ?? 50,
      skip: query.skip ?? 0,
      include: {
        client: { select: { id: true, name: true, phone: true } },
        equipment: { select: { id: true, name: true } },
      },
    });
  }

  /** OT con cliente, equipo, costos, evidencias, comisión y utilidad. */
  async get(technicianId: string, id: string) {
    const wo = await this.prisma.workOrder.findFirst({
      where: { id, technicianId },
      include: {
        client: true,
        equipment: { include: { type: true } },
        costs: { orderBy: { createdAt: 'asc' } },
        evidence: { orderBy: { createdAt: 'asc' } },
        commissionCharge: true,
        // La cuenta de cobro vigente (las anuladas no).
        collectionAccounts: { where: { status: { not: 'VOIDED' } }, take: 1 },
      },
    });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    return {
      ...wo,
      totals: profitOf({
        chargedAmount: wo.chargedAmount,
        costs: wo.costs,
        commissionAmount: wo.commissionCharge?.commissionAmount ?? null,
      }),
    };
  }

  private async own(technicianId: string, id: string) {
    const wo = await this.prisma.workOrder.findFirst({
      where: { id, technicianId },
      include: {
        equipment: { include: { type: true } },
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

    const hasCoords = dto.latitude != null && dto.longitude != null;
    try {
      return await this.createWithCode(technicianId, dto, client, hasCoords);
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
    hasCoords: boolean,
    extra: Partial<Prisma.WorkOrderUncheckedCreateInput> = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      // UPDATE ... RETURNING: dos OT creadas a la vez reciben consecutivos distintos.
      const account = await tx.technician.update({
        where: { id: technicianId },
        data: { workOrderSeq: { increment: 1 } },
        select: { accountNumber: true, workOrderSeq: true },
      });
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
          latitude: hasCoords ? dto.latitude : client.latitude,
          longitude: hasCoords ? dto.longitude : client.longitude,
          ...extra,
        },
      });
    });
  }

  /**
   * OT de un mantenimiento recurrente (la llama el plan): preventiva, con el
   * equipo, a la fecha del plan. Una por plan y fecha: si ya existe, false.
   */
  async createFromPlan(
    technicianId: string,
    equipment: { id: string; client: { id: string; address: string | null; latitude: number | null; longitude: number | null } },
    plan: { planId: string; dueAt: Date; title: string; durationMinutes: number | null },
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
        },
        equipment.client,
        false,
        { maintenancePlanId: plan.planId, planDueAt: plan.dueAt },
      );
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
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
    const hasCoords = dto.latitude != null && dto.longitude != null;
    try {
      const workOrder = await this.createWithCode(technicianId, dto, client, hasCoords, {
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

  async update(technicianId: string, id: string, dto: UpdateWorkOrderDto) {
    const wo = await this.own(technicianId, id);
    if (isClosed(wo.status)) throw new ConflictException('La OT ya está cerrada y no se puede cambiar');
    const { scheduledAt, checklist, ...rest } = dto;
    await this.prisma.workOrder.update({
      where: { id },
      data: {
        ...rest,
        ...(scheduledAt === undefined ? {} : { scheduledAt: scheduledAt ? new Date(scheduledAt) : null }),
        ...(checklist ? { checklist: { ...asObject(wo.checklist), ...checklist } as Prisma.InputJsonValue } : {}),
      },
    });
    return this.get(technicianId, id);
  }

  /** Iniciar, poner en espera o cancelar. Repetir el mismo cambio no falla (reenvío sin conexión). */
  async changeStatus(technicianId: string, id: string, dto: ChangeStatusDto) {
    const wo = await this.own(technicianId, id);
    const to = dto.status as WorkOrderStatus;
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

    // Condicional: si otra petición cambió el estado en el medio, no se pisa.
    const { count } = await this.prisma.workOrder.updateMany({
      where: { id, technicianId, status: { in: statusesBefore(to) } },
      data,
    });
    if (count === 0) throw new ConflictException('La OT cambió de estado mientras tanto; vuelva a cargarla');
    return this.get(technicianId, id);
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
    const chargedAmount = wo.source === 'SHOTRA' && wo.shotraAgreedPrice != null ? wo.shotraAgreedPrice : dto.chargedAmount;
    const period = periodKey(now);
    const commission = await this.schemes.commissionFor(chargedAmount, period);

    const closed = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.workOrder.updateMany({
        where: { id, technicianId, status: { in: statusesBefore('COMPLETED') } },
        data: {
          status: 'COMPLETED',
          completedAt,
          startedAt: wo.startedAt ?? completedAt,
          chargedAmount,
          checklist: checklist as Prisma.InputJsonValue,
          findings: dto.findings ?? wo.findings,
          recommendations: dto.recommendations ?? wo.recommendations,
          signedByName: dto.signedByName ?? wo.signedByName,
        },
      });
      if (count === 0) return false;

      if (commission && commission.commissionAmount > 0) {
        await tx.commissionCharge.create({
          data: {
            workOrderId: id,
            technicianId,
            source: wo.source,
            grossAmount: chargedAmount,
            ratePercent: commission.ratePercent,
            commissionAmount: commission.commissionAmount,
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
      },
    });
  }

  async updateCost(technicianId: string, workOrderId: string, costId: string, dto: UpdateCostDto) {
    await this.openForCosts(technicianId, workOrderId);
    const cost = await this.prisma.workOrderCost.findFirst({ where: { id: costId, workOrderId } });
    if (!cost) throw new NotFoundException('Costo no encontrado');
    const quantity = dto.quantity ?? cost.quantity;
    const unitCost = dto.unitCost ?? cost.unitCost;
    return this.prisma.workOrderCost.update({
      where: { id: costId },
      data: { ...dto, quantity, unitCost, total: costTotal(quantity, unitCost) },
    });
  }

  async removeCost(technicianId: string, workOrderId: string, costId: string) {
    await this.openForCosts(technicianId, workOrderId);
    // Repetir el borrado (reenvío sin conexión) no falla.
    const { count } = await this.prisma.workOrderCost.deleteMany({ where: { id: costId, workOrderId } });
    return { deleted: count > 0 };
  }

  // ─── Resumen del mes ───────────────────────────────────────────────────────

  /** OT cerradas en el mes (hora de Colombia): ingresos, costos, comisión y utilidad. */
  async summary(technicianId: string, period: string) {
    const { from, to } = periodBounds(period);
    const [completed, open] = await Promise.all([
      this.prisma.workOrder.findMany({
        where: { technicianId, status: 'COMPLETED', completedAt: { gte: from, lt: to } },
        select: {
          chargedAmount: true,
          costs: { select: { total: true } },
          commissionCharge: { select: { commissionAmount: true } },
        },
      }),
      this.prisma.workOrder.count({
        where: { technicianId, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } },
      }),
    ]);

    const totals = completed
      .map((wo) => profitOf({
        chargedAmount: wo.chargedAmount,
        costs: wo.costs,
        commissionAmount: wo.commissionCharge?.commissionAmount ?? null,
      }))
      .reduce(
        (acc, t) => ({
          revenue: acc.revenue + t.revenue,
          costs: acc.costs + t.costs,
          commission: acc.commission + t.commission,
          profit: acc.profit + t.profit,
        }),
        { revenue: 0, costs: 0, commission: 0, profit: 0 },
      );
    const round = (v: number) => Math.round(v * 100) / 100;
    return {
      period,
      completedCount: completed.length,
      openCount: open,
      revenue: round(totals.revenue),
      costs: round(totals.costs),
      commission: round(totals.commission),
      profit: round(totals.profit),
    };
  }
}
