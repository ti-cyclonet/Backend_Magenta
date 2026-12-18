import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { ClientReportService } from '../work-orders/client-report.service';
import { ShotraClient } from './shotra.client';
import { ShotraCancelledDto, ShotraContractDto } from './shotra-contract.dto';

const APP_URL = () => (process.env.MAGENTA_APP_URL || 'https://magenta.cyclonet.com.co').replace(/\/+$/, '');

/**
 * Puente con Shotra. Shotra es dueño del contrato, su comisión y su
 * calificación; Magenta, de la ejecución de la OT. Se unen por shotraContractId.
 * - Contrato firmado en Shotra → OT en Magenta (para el ofertante, si usa Magenta).
 * - OT terminada en Magenta → Shotra marca el contrato como entregado, con el
 *   enlace del informe para el solicitante.
 * - Contrato cancelado en Shotra → se cancela la OT si sigue abierta.
 */
@Injectable()
export class ShotraBridgeService implements OnModuleInit {
  private readonly logger = new Logger(ShotraBridgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly workOrders: WorkOrdersService,
    private readonly reports: ClientReportService,
    private readonly shotra: ShotraClient,
  ) {}

  onModuleInit() {
    // Al cerrar una OT de Shotra, se avisa la entrega (sin frenar la respuesta al técnico).
    this.workOrders.shotraCompleted$.subscribe((id) => void this.notifyDelivered(id));
  }

  async receiveContract(dto: ShotraContractDto) {
    const technician = await this.prisma.technician.findUnique({ where: { authorizaUserId: dto.provider.authorizaUserId } });
    if (!technician) return { created: false, reason: 'NOT_MAGENTA_USER' as const };

    const client = await this.clientFor(technician.id, dto);
    const equipment = dto.request.equipment ? await this.equipmentFor(technician.id, client.id, dto) : null;
    const { workOrder, created } = await this.workOrders.createFromShotra(
      technician.id,
      client,
      {
        clientId: client.id,
        equipmentId: equipment?.id,
        kind: /manten/i.test(dto.request.category ?? '') ? 'PREVENTIVE' : 'CORRECTIVE',
        title: dto.request.title.slice(0, 160),
        description: [dto.request.category && `Servicio de Shotra: ${dto.request.category}.`, dto.request.description]
          .filter(Boolean).join('\n\n').slice(0, 4000) || undefined,
        scheduledAt: dto.request.scheduledAt,
        address: dto.request.address,
        latitude: dto.request.latitude,
        longitude: dto.request.longitude,
      },
      { contractId: dto.contractId, code: dto.code, agreedPrice: dto.agreedPrice, currency: dto.currency },
    );
    if (created) this.logger.log(`OT ${workOrder.code} creada del contrato ${dto.code} de Shotra`);
    return { created, workOrderId: workOrder.id, workOrderCode: workOrder.code };
  }

  /**
   * Equipo del cliente con la plantilla de su tipo (campos y checklist). Si el
   * cliente ya tiene uno igual (tipo, marca, modelo y ubicación), se reutiliza:
   * así su hoja de vida junta los trabajos de Shotra y los propios. Un tipo
   * que no existe en Magenta queda como "Otro".
   */
  private async equipmentFor(technicianId: string, clientId: string, dto: ShotraContractDto) {
    const e = dto.request.equipment!;
    const types = await this.prisma.equipmentType.findMany({
      where: { key: { in: [e.typeKey, 'otro'] }, OR: [{ technicianId: null }, { technicianId }] },
    });
    // El propio del técnico gana sobre el global con la misma clave.
    const pick = (key: string) => types.find((t) => t.key === key && t.technicianId) ?? types.find((t) => t.key === key);
    const type = pick(e.typeKey) ?? pick('otro');
    if (!type) return null;

    const clean = (v?: string) => v?.trim() || null;
    const same = (a: string | null, b: string | null) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();
    const brand = clean(e.brand), model = clean(e.model), location = clean(e.location);
    const candidates = await this.prisma.equipment.findMany({ where: { technicianId, clientId, typeId: type.id, archivedAt: null } });
    const existing = candidates.find((x) => same(x.brand, brand) && same(x.model, model) && same(x.location, location));
    if (existing) return existing;

    const base = type.key === 'otro' && clean(e.typeName) ? clean(e.typeName)! : type.name;
    return this.prisma.equipment.create({
      data: {
        technicianId,
        clientId,
        typeId: type.id,
        name: (location ? `${base} (${location})` : base).slice(0, 120),
        brand,
        model,
        location,
      },
    });
  }

  /** Catálogo de tipos de equipo de Magenta (los globales) para elegir en Shotra. */
  async equipmentTypes() {
    const types = await this.prisma.equipmentType.findMany({
      where: { technicianId: null },
      select: { key: true, name: true, icon: true },
      orderBy: { name: 'asc' },
    });
    // "Otro" al final.
    return [...types.filter((t) => t.key !== 'otro'), ...types.filter((t) => t.key === 'otro')];
  }

  /** El solicitante de Shotra como cliente del técnico (uno por solicitante; no pisa lo que el técnico editó). */
  private async clientFor(technicianId: string, dto: ShotraContractDto) {
    const where = { technicianId_shotraRequesterId: { technicianId, shotraRequesterId: dto.requester.authorizaUserId } };
    const existing = await this.prisma.client.findUnique({ where });
    if (existing) {
      if (existing.archivedAt) await this.prisma.client.update({ where: { id: existing.id }, data: { archivedAt: null } });
      return existing;
    }
    try {
      return await this.prisma.client.create({
        data: {
          technicianId,
          shotraRequesterId: dto.requester.authorizaUserId,
          name: (dto.requester.name || 'Cliente de Shotra').slice(0, 160),
          phone: dto.requester.phone ?? null,
          email: dto.requester.email ?? null,
          address: dto.request.address ?? null,
          latitude: dto.request.latitude ?? null,
          longitude: dto.request.longitude ?? null,
          notes: 'Llegó por Shotra.',
        },
      });
    } catch (err) {
      // Dos contratos del mismo solicitante a la vez: gana el primero.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return this.prisma.client.findUniqueOrThrow({ where });
      }
      throw err;
    }
  }

  /**
   * Avisa a Shotra que la OT terminó. Si no responde, queda el error y el
   * reintento lo vuelve a intentar; nunca frena el cierre de la OT.
   */
  async notifyDelivered(workOrderId: string): Promise<boolean> {
    const wo = await this.prisma.workOrder.findUnique({ where: { id: workOrderId }, include: { technician: true } });
    if (!wo || wo.source !== 'SHOTRA' || !wo.shotraContractId || wo.status !== 'COMPLETED' || wo.shotraDeliveredAt) return false;
    try {
      const link = await this.reports.issue(wo.technicianId, wo.id).catch(() => null);
      await this.shotra.delivered(wo.shotraContractId, {
        providerAuthorizaUserId: wo.technician.authorizaUserId,
        completedAt: (wo.completedAt ?? new Date()).toISOString(),
        reportUrl: link ? `${APP_URL()}/informe/${link.token}` : null,
        workOrderCode: wo.code,
      });
      await this.prisma.workOrder.update({ where: { id: wo.id }, data: { shotraDeliveredAt: new Date(), shotraSyncError: null } });
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`No se pudo avisar a Shotra la entrega de ${wo.code}: ${message}`);
      await this.prisma.workOrder.update({ where: { id: wo.id }, data: { shotraSyncError: message.slice(0, 500) } });
      return false;
    }
  }

  /**
   * El contrato se canceló en Shotra: la OT abierta queda cancelada con el
   * motivo. Repetir el aviso no falla; una OT ya terminada no cambia.
   */
  async contractCancelled(contractId: string, dto: ShotraCancelledDto) {
    const wo = await this.prisma.workOrder.findUnique({ where: { shotraContractId: contractId }, include: { technician: true } });
    if (!wo) return { found: false };
    if (wo.technician.authorizaUserId !== dto.providerAuthorizaUserId) {
      throw new BadRequestException('El técnico de Magenta no es el ofertante de este contrato');
    }
    if (wo.status === 'CANCELLED' || wo.status === 'COMPLETED') return { found: true, status: wo.status, changed: false };
    const who = dto.byRequester === false ? 'usted' : 'el cliente';
    const reason = `Cancelado en Shotra por ${who}${dto.reason?.trim() ? `: ${dto.reason.trim()}` : ''}`.slice(0, 500);
    const { count } = await this.prisma.workOrder.updateMany({
      where: { id: wo.id, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason },
    });
    this.logger.log(`OT ${wo.code} cancelada desde Shotra (contrato ${contractId})`);
    return { found: true, status: count ? 'CANCELLED' : wo.status, changed: count > 0 };
  }

  /** Reintenta los avisos de entrega pendientes (Shotra caído o reiniciando). */
  @Cron('*/15 * * * *')
  async retryDeliveries() {
    const pending = await this.prisma.workOrder.findMany({
      where: { source: 'SHOTRA', status: 'COMPLETED', shotraDeliveredAt: null, shotraContractId: { not: null } },
      select: { id: true },
      take: 50,
    });
    for (const { id } of pending) await this.notifyDelivered(id);
  }
}
