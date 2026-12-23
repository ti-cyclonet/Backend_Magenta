import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { MaintenancePlan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizaClient } from '../commissions/authoriza.client';
import { EquipmentService } from '../equipment/equipment.service';
import { lockActiveMember } from '../team/order-access';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { MaintenancePlanDto } from './dto/plan.dto';
import { PlanUnit, addInterval, dayOfMonth, isDue, upcomingDates } from './plan-schedule';

/** Por si un plan semanal tiene muchos días de anticipación: tope de OT por corrida. */
const MAX_PER_RUN = 4;

/** Espera máxima para saber si la cuenta está suspendida. */
const STATUS_TIMEOUT_MS = 5000;

/** El técnico fijo, con el nombre para mostrarlo. */
export const PLAN_INCLUDE = { assignedTechnician: { select: { id: true, displayName: true } } } as const;

/**
 * Mantenimientos recurrentes: un plan por equipo ("cada 3 meses, a las 9").
 * Unos días antes de cada fecha se crea sola la OT preventiva (una por plan y
 * fecha), con el equipo y su plantilla, y aparece en la agenda. Luego el plan
 * avanza a la siguiente fecha, que también queda como próximo mantenimiento
 * del equipo.
 */
@Injectable()
export class MaintenancePlansService {
  private readonly logger = new Logger(MaintenancePlansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly equipment: EquipmentService,
    private readonly workOrders: WorkOrdersService,
    private readonly authoriza: AuthorizaClient,
  ) {}

  async get(technicianId: string, equipmentId: string) {
    await this.equipment.own(technicianId, equipmentId);
    return this.prisma.maintenancePlan.findUnique({ where: { equipmentId }, include: PLAN_INCLUDE });
  }

  /**
   * Visitas futuras de los planes activos en [from, to) que todavía no tienen
   * OT (para la agenda). Rango máximo de 13 meses.
   */
  async visits(technicianId: string, from: Date, to: Date) {
    if (!(to > from)) throw new BadRequestException('El rango de fechas no es válido');
    if (to.getTime() - from.getTime() > 400 * 24 * 60 * 60 * 1000) throw new BadRequestException('El rango máximo es de 13 meses');
    const plans = await this.prisma.maintenancePlan.findMany({
      where: { technicianId, active: true, nextDueAt: { lt: to }, equipment: { archivedAt: null, client: { archivedAt: null } } },
      include: { ...PLAN_INCLUDE, equipment: { select: { id: true, name: true, client: { select: { id: true, name: true } } } } },
    });
    return plans
      .flatMap((p) =>
        upcomingDates({ nextDueAt: p.nextDueAt, every: p.every, unit: p.unit as PlanUnit }, from, to).map((dueAt) => ({
          planId: p.id,
          technicianId: p.technicianId,
          assignedTechnician: p.assignedTechnician,
          dueAt,
          durationMinutes: p.durationMinutes,
          title: p.title || `Mantenimiento preventivo: ${p.equipment.name}`,
          equipment: { id: p.equipment.id, name: p.equipment.name },
          client: p.equipment.client,
        })),
      )
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
      .slice(0, 500);
  }

  /** Crea o cambia el plan del equipo y, si ya toca, crea la OT. */
  async save(technicianId: string, equipmentId: string, dto: MaintenancePlanDto) {
    const eq = await this.equipment.own(technicianId, equipmentId);
    if (eq.archivedAt) throw new BadRequestException('El equipo está archivado');
    const nextDueAt = new Date(dto.nextDueAt);
    const data = {
      every: dto.every,
      unit: dto.unit,
      nextDueAt,
      durationMinutes: dto.durationMinutes ?? null,
      leadDays: dto.leadDays ?? 7,
      title: dto.title?.trim() || null,
      active: dto.active ?? true,
      assignedTechnicianId: dto.assignedTechnicianId,
    };
    const plan = await this.prisma.$transaction(async (tx) => {
      if (dto.assignedTechnicianId) await lockActiveMember(tx, technicianId, dto.assignedTechnicianId);
      return tx.maintenancePlan.upsert({
        where: { equipmentId },
        create: { ...data, technicianId, equipmentId },
        update: data,
      });
    });
    await this.prisma.equipment.update({ where: { id: equipmentId }, data: { nextMaintenanceAt: nextDueAt } });
    if (plan.active) await this.generate(plan);
    return this.prisma.maintenancePlan.findUnique({ where: { id: plan.id }, include: PLAN_INCLUDE });
  }

  async remove(technicianId: string, equipmentId: string) {
    await this.equipment.own(technicianId, equipmentId);
    const { count } = await this.prisma.maintenancePlan.deleteMany({ where: { equipmentId, technicianId } });
    return { deleted: count > 0 };
  }

  /**
   * Crea las OT del plan que ya tocan y lo avanza. Idempotente: la OT es
   * única por plan y fecha, así que correrlo dos veces no la duplica.
   *
   * Con la cuenta suspendida no crea nada y el plan se queda donde estaba: al
   * ponerse al día sigue solo, sin crear los ciclos que ya pasaron.
   */
  async generate(plan: MaintenancePlan, now = new Date(), suspended = new Map<string, boolean>()): Promise<number> {
    if (!isDue(plan.nextDueAt, plan.leadDays, now)) return 0;
    if (!suspended.has(plan.technicianId)) suspended.set(plan.technicianId, await this.isSuspended(plan.technicianId));
    if (suspended.get(plan.technicianId)) return 0;
    const eq = await this.prisma.equipment.findUnique({ where: { id: plan.equipmentId }, include: { client: true } });
    if (!eq || eq.archivedAt || eq.client.archivedAt) {
      await this.prisma.maintenancePlan.update({ where: { id: plan.id }, data: { active: false } });
      return 0;
    }
    let due = plan.nextDueAt;
    const anchor = plan.unit === 'MONTHS' ? dayOfMonth(plan.nextDueAt) : undefined;
    let created = 0;
    // Los ciclos vencidos se saltan sin contar; el tope es de OT creadas.
    for (let i = 0; i < 520 && created < MAX_PER_RUN && isDue(due, plan.leadDays, now); i++) {
      // Una fecha que ya pasó hace más de un ciclo no se crea: se salta a la siguiente.
      const next = addInterval(due, plan.every, plan.unit as PlanUnit, anchor);
      if (next.getTime() > now.getTime() || due.getTime() > now.getTime() - 24 * 60 * 60 * 1000) {
        const made = await this.workOrders.createFromPlan(plan.technicianId, eq, {
          planId: plan.id,
          dueAt: due,
          title: plan.title || `Mantenimiento preventivo: ${eq.name}`,
          durationMinutes: plan.durationMinutes,
          assignedTechnicianId: plan.assignedTechnicianId,
        });
        if (made) created++;
      }
      due = next;
    }
    if (due.getTime() !== plan.nextDueAt.getTime()) {
      await this.prisma.maintenancePlan.update({ where: { id: plan.id }, data: { nextDueAt: due } });
      await this.prisma.equipment.update({ where: { id: eq.id }, data: { nextMaintenanceAt: due } });
    }
    return created;
  }

  /** 6:00 a. m. de Colombia: crea las OT de los planes que ya tocan. */
  @Cron('0 11 * * *')
  async generateAll(now = new Date()) {
    const plans = await this.prisma.maintenancePlan.findMany({ where: { active: true, nextDueAt: { lte: new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000) } } });
    let total = 0;
    const suspended = new Map<string, boolean>(); // una consulta por cuenta
    for (const plan of plans) {
      try {
        total += await this.generate(plan, now, suspended);
      } catch (err) {
        this.logger.warn(`Plan ${plan.id}: ${err instanceof Error ? err.message : err}`);
      }
    }
    if (total) this.logger.log(`Mantenimientos recurrentes: ${total} OT creada(s)`);
    const stopped = [...suspended.values()].filter(Boolean).length;
    if (stopped) this.logger.log(`Mantenimientos recurrentes: ${stopped} cuenta(s) suspendida(s) sin OT nuevas`);
    return total;
  }

  /**
   * ¿Authoriza suspendió o canceló el contrato de uso? Si no responde, se
   * sigue: es peor perder un mantenimiento que crear uno de más.
   */
  private async isSuspended(technicianId: string): Promise<boolean> {
    try {
      const { authorizaUserId } = await this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId }, select: { authorizaUserId: true } });
      const { status } = await this.authoriza.usageContract(authorizaUserId, STATUS_TIMEOUT_MS);
      return status !== 'ACTIVE' && status !== 'PENDING';
    } catch (err) {
      this.logger.warn(`Técnico ${technicianId}: no se pudo leer su contrato de uso (${err instanceof Error ? err.message : err})`);
      return false;
    }
  }
}
