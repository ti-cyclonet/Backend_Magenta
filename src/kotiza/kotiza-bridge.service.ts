import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { KotizaAppointmentDto } from './kotiza-appointment.dto';

/** 300 123 45 67, +57 3001234567 y 3001234567 son el mismo celular. */
export const phoneKey = (v?: string | null) => (v ?? '').replace(/\D/g, '').slice(-10);

/**
 * Puente con Kotiza. Un negocio de servicios técnicos recibe citas en su
 * cotizador; al confirmarlas, aquí nace la orden de trabajo. El cliente es del
 * negocio: la orden es DIRECT, con la misma comisión y reglas de las propias.
 *
 * Kotiza manda cómo está la cita, no qué le pasó: si un envío falla y se
 * repite, o llegan dos a la vez, el resultado es el mismo. Una orden por cita.
 */
@Injectable()
export class KotizaBridgeService {
  private readonly logger = new Logger(KotizaBridgeService.name);

  constructor(private readonly prisma: PrismaService, private readonly workOrders: WorkOrdersService) {}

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
    const changed = await this.apply(wo.id, wo.scheduledAt, dto);
    return { linked: true, workOrderCode: wo.code, changed };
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
