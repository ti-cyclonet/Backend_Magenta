import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { visibleTo } from '../team/order-access';
import { KotizaAppointmentDto } from './kotiza-appointment.dto';
import { KotizaClient } from './kotiza.client';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Una orden sin duración ocupa una hora en la agenda de Kotiza. */
const DEFAULT_MINUTES = 60;
/** Un cambio de hace más de esto ya no se reintenta. */
const RETRY_FOR = 7 * DAY;

/** 300 123 45 67, +57 3001234567 y 3001234567 son el mismo celular. */
export const phoneKey = (v?: string | null) => (v ?? '').replace(/\D/g, '').slice(-10);

/**
 * Puente con Kotiza. Un negocio de servicios técnicos recibe citas en su
 * cotizador; al confirmarlas, aquí nace la orden de trabajo. El cliente es del
 * negocio: la orden es DIRECT, con la misma comisión y reglas de las propias.
 *
 * Kotiza manda cómo está la cita, no qué le pasó: si un envío falla y se
 * repite, o llegan dos a la vez, el resultado es el mismo. Una orden por cita.
 *
 * De vuelta va igual: mover, cancelar o terminar aquí esa orden cambia la cita.
 * La orden queda con kotizaPending hasta que Kotiza responde. Lo que llega de
 * Kotiza no se le devuelve, así que no hay ciclos.
 */
@Injectable()
export class KotizaBridgeService implements OnModuleInit {
  private readonly logger = new Logger(KotizaBridgeService.name);

  constructor(private readonly prisma: PrismaService, private readonly workOrders: WorkOrdersService, private readonly kotiza: KotizaClient) {}

  onModuleInit() {
    this.workOrders.kotizaChanged$.subscribe((id) => void this.notify(id));
  }

  /** ¿Esta cuenta de CycloNet usa Magenta? Kotiza lo pregunta antes de ofrecer la conexión. */
  async account(authorizaUserId: string) {
    const t = await this.prisma.technician.findUnique({ where: { authorizaUserId }, select: { displayName: true, teamName: true } });
    return { usesMagenta: !!t, name: t ? t.teamName || t.displayName : null };
  }

  async syncAppointment(citaId: string, dto: KotizaAppointmentDto) {
    const technician = await this.prisma.technician.findUnique({ where: { authorizaUserId: dto.authorizaUserId }, select: { id: true } });
    if (!technician) return { linked: false, reason: 'NOT_MAGENTA_USER' as const };

    const wo = await this.prisma.workOrder.findUnique({ where: { kotizaCitaId: citaId } });
    if (!wo) {
      if (dto.status !== 'CONFIRMED') return { linked: true, workOrderCode: null, changed: false };
      const client = await this.clientFor(technician.id, dto);
      const { workOrder, created } = await this.workOrders.createFromKotiza(
        technician.id,
        client,
        {
          clientId: client.id,
          kind: /instal/i.test(dto.title) ? 'INSTALLATION' : /manten/i.test(dto.title) ? 'PREVENTIVE' : 'CORRECTIVE',
          title: dto.title,
          description: dto.description || undefined,
          scheduledAt: dto.scheduledAt,
          durationMinutes: dto.durationMinutes,
          address: dto.address || undefined,
          agreedAmount: dto.quotedPrice ?? undefined,
        },
        { citaId, business: dto.businessName },
      );
      if (created) this.logger.log(`OT ${workOrder.code} creada de una cita de Kotiza`);
      return { linked: true, workOrderCode: workOrder.code, changed: created };
    }

    if (wo.technicianId !== technician.id) throw new BadRequestException('La orden de esa cita es de otra cuenta');
    // Aquí ya se canceló o terminó esa misma visita (p. ej. con la conexión apagada): se le cuenta a Kotiza.
    if (dto.status === 'CONFIRMED' && (wo.status === 'CANCELLED' || wo.status === 'COMPLETED') && wo.scheduledAt?.getTime() === new Date(dto.scheduledAt).getTime()) {
      await this.prisma.workOrder.updateMany({ where: { id: wo.id }, data: { kotizaPending: true } });
      void this.notify(wo.id);
      return { linked: true, workOrderCode: wo.code, changed: false };
    }
    const changed = await this.apply(wo.id, wo.scheduledAt, dto);
    return { linked: true, workOrderCode: wo.code, changed };
  }

  /**
   * Horas en las que la cuenta ya tiene trabajo: sus órdenes abiertas y las que
   * le asignó una empresa. Kotiza no las ofrece. Solo van la hora y el código.
   */
  async busy(authorizaUserId: string, from: Date, to: Date) {
    const technician = await this.prisma.technician.findUnique({ where: { authorizaUserId }, select: { id: true } });
    if (!technician) return [];
    const list = await this.prisma.workOrder.findMany({
      where: { ...visibleTo(technician.id), status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] }, scheduledAt: { gt: new Date(from.getTime() - DAY), lt: to } },
      select: { code: true, scheduledAt: true, durationMinutes: true, kotizaCitaId: true },
      orderBy: { scheduledAt: 'asc' },
      take: 2000,
    });
    return list
      .map((o) => ({ start: o.scheduledAt!, end: new Date(o.scheduledAt!.getTime() + (o.durationMinutes ?? DEFAULT_MINUTES) * MIN), workOrderCode: o.code, appointmentId: o.kotizaCitaId }))
      .filter((o) => o.end > from);
  }

  /** Los avisos de una misma orden van en fila: el más viejo nunca llega de último. */
  private readonly queues = new Map<string, Promise<boolean>>();

  /** Le cuenta a Kotiza cómo está la orden. Nunca frena ni daña el cambio del técnico. */
  notify(id: string): Promise<boolean> {
    const next = (this.queues.get(id) ?? Promise.resolve(true)).then(() => this.send(id)).catch((err) => {
      this.logger.warn(`No se pudo avisar a Kotiza; se reintenta: ${err instanceof Error ? err.message : err}`);
      return false;
    });
    this.queues.set(id, next);
    void next.finally(() => { if (this.queues.get(id) === next) this.queues.delete(id); });
    return next;
  }

  private async send(id: string): Promise<boolean> {
    const wo = await this.prisma.workOrder.findUnique({ where: { id }, include: { technician: { select: { authorizaUserId: true } } } });
    if (!wo?.kotizaPending || !wo.kotizaCitaId) return true;
    await this.kotiza.appointmentChanged(wo.kotizaCitaId, {
      authorizaUserId: wo.technician.authorizaUserId,
      status: wo.status === 'CANCELLED' || wo.status === 'COMPLETED' ? wo.status : 'SCHEDULED',
      scheduledAt: wo.scheduledAt?.toISOString() ?? null,
      durationMinutes: wo.durationMinutes,
    });
    // Si cambió mientras tanto, sigue marcada y sale otra vez con lo nuevo.
    await this.prisma.workOrder.updateMany({ where: { id, updatedAt: wo.updatedAt }, data: { kotizaPending: false } });
    return true;
  }

  /** Reintenta lo que Kotiza no alcanzó a recibir. Tres fallas seguidas = Kotiza caída. */
  @Cron('*/5 * * * *')
  async retryNotifications() {
    const pending = await this.prisma.workOrder.findMany({
      where: { kotizaPending: true, updatedAt: { gt: new Date(Date.now() - RETRY_FOR) } },
      select: { id: true }, orderBy: { updatedAt: 'asc' }, take: 100,
    });
    let failures = 0;
    for (const { id } of pending) {
      failures = (await this.notify(id)) ? 0 : failures + 1;
      if (failures === 3) return;
    }
  }

  /** Condicional por estado: una orden terminada no cambia, y una ya empezada solo se puede cancelar. */
  private async apply(id: string, current: Date | null, dto: KotizaAppointmentDto) {
    if (dto.status === 'CANCELLED') {
      const { count } = await this.prisma.workOrder.updateMany({
        where: { id, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: `Cita cancelada en Kotiza por ${dto.cancelledByClient ? 'el cliente' : 'el negocio'}` },
      });
      return count > 0;
    }
    const scheduledAt = dto.status === 'PENDING' ? null : new Date(dto.scheduledAt);
    if ((current?.getTime() ?? null) === (scheduledAt?.getTime() ?? null)) return false;
    const { count } = await this.prisma.workOrder.updateMany({ where: { id, status: 'SCHEDULED' }, data: { scheduledAt } });
    return count > 0;
  }

  /** El cliente de la cita: si el técnico ya tiene uno con ese celular, es el mismo (no pisa lo que él editó). */
  private async clientFor(technicianId: string, dto: KotizaAppointmentDto) {
    const key = phoneKey(dto.client.phone);
    if (key.length >= 7) {
      const withPhone = await this.prisma.client.findMany({
        where: { technicianId, phone: { not: null } },
        select: { id: true, phone: true, archivedAt: true, address: true, latitude: true, longitude: true },
        orderBy: { createdAt: 'asc' },
      });
      const same = withPhone.filter((c) => phoneKey(c.phone) === key);
      const existing = same.find((c) => !c.archivedAt) ?? same[0];
      if (existing) {
        if (existing.archivedAt) await this.prisma.client.update({ where: { id: existing.id }, data: { archivedAt: null } });
        return existing;
      }
    }
    return this.prisma.client.create({
      data: {
        technicianId,
        name: dto.client.name,
        phone: dto.client.phone || null,
        email: dto.client.email || null,
        address: dto.address || null,
        notes: `Llegó por Kotiza (${dto.businessName}).`,
      },
    });
  }
}
