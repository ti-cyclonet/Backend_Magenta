import { randomBytes } from 'crypto';
import { ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { visibleTo } from '../team/order-access';
import { PrismaService } from '../prisma/prisma.service';
import { ChecklistItemDef } from '../equipment/equipment-template';
import { RatingDto } from './dto/work-order.dto';

/** Lo que dura el enlace del informe. */
export const REPORT_LINK_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 32 bytes en base64url: 43 caracteres. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function newReportToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Informe de una OT terminada para el cliente del técnico, por enlace y sin
 * cuenta. Solo lectura y sin plata: no lleva el valor cobrado, los costos ni
 * la comisión. Los clientes propios pueden calificar el trabajo una vez.
 */
@Injectable()
export class ClientReportService {
  constructor(private readonly prisma: PrismaService) {}

  /** Enlace vigente de la OT; si no tiene o ya venció, uno nuevo. */
  async issue(technicianId: string, workOrderId: string) {
    const wo = await this.prisma.workOrder.findFirst({ where: { id: workOrderId, ...visibleTo(technicianId) } });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    if (wo.status !== 'COMPLETED') throw new ConflictException('El informe se envía cuando la orden está terminada');

    if (wo.reportToken && wo.reportTokenExpiresAt && wo.reportTokenExpiresAt.getTime() > Date.now()) {
      return { token: wo.reportToken, expiresAt: wo.reportTokenExpiresAt };
    }
    const token = newReportToken();
    const expiresAt = new Date(Date.now() + REPORT_LINK_DAYS * DAY_MS);
    await this.prisma.workOrder.update({ where: { id: wo.id }, data: { reportToken: token, reportTokenExpiresAt: expiresAt } });
    return { token, expiresAt };
  }

  /** Desactiva el enlace: quien lo tenga ya no ve el informe. */
  async revoke(technicianId: string, workOrderId: string) {
    const res = await this.prisma.workOrder.updateMany({
      where: { id: workOrderId, ...visibleTo(technicianId) },
      data: { reportToken: null, reportTokenExpiresAt: null },
    });
    if (!res.count) throw new NotFoundException('Orden de trabajo no encontrada');
    return { revoked: true };
  }

  private async byToken(token: string) {
    if (!TOKEN_FORMAT.test(token || '')) throw new NotFoundException('Este informe no existe o el técnico desactivó el enlace');
    const wo = await this.prisma.workOrder.findUnique({
      where: { reportToken: token },
      include: {
        technician: { select: { displayName: true, phone: true, teamName: true } },
        assignedTechnician: { select: { displayName: true } },
        client: { select: { name: true } },
        equipment: { include: { type: true } },
        evidence: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!wo || wo.status !== 'COMPLETED') throw new NotFoundException('Este informe no existe o el técnico desactivó el enlace');
    if (!wo.reportTokenExpiresAt || wo.reportTokenExpiresAt.getTime() <= Date.now()) {
      throw new GoneException('El enlace de este informe venció. Pídale al técnico uno nuevo.');
    }
    return wo;
  }

  async view(token: string) {
    const wo = await this.byToken(token);
    const defs: ChecklistItemDef[] = Array.isArray(wo.equipment?.type.checklist)
      ? (wo.equipment!.type.checklist as unknown as ChecklistItemDef[])
      : [];
    const answers = (wo.checklist ?? {}) as Record<string, unknown>;
    const photo = (e: (typeof wo.evidence)[number]) => ({ id: e.id, stage: e.stage, url: e.url, caption: e.caption, takenAt: e.takenAt });

    return {
      code: wo.code,
      title: wo.title,
      kind: wo.kind,
      startedAt: wo.startedAt,
      completedAt: wo.completedAt,
      address: wo.address,
      // Con empresa: responde la empresa (nombre y teléfono) y se dice quién hizo el trabajo.
      technician: { name: wo.technician.teamName ?? wo.technician.displayName, phone: wo.technician.phone },
      performedBy: wo.technician.teamName ? (wo.assignedTechnician ?? wo.technician).displayName : null,
      client: { name: wo.client.name },
      equipment: wo.equipment
        ? {
            name: wo.equipment.name,
            type: wo.equipment.type.name,
            icon: wo.equipment.type.icon,
            brand: wo.equipment.brand,
            model: wo.equipment.model,
            serial: wo.equipment.serial,
            location: wo.equipment.location,
            status: wo.equipment.status,
            nextMaintenanceAt: wo.equipment.nextMaintenanceAt,
          }
        : null,
      checklist: defs
        .filter((d) => d.type !== 'photo' && answers[d.key] !== undefined && answers[d.key] !== null && answers[d.key] !== '')
        .map((d) => ({ key: d.key, label: d.label, type: d.type, unit: d.unit ?? null, value: answers[d.key] })),
      checklistPhotos: defs
        .filter((d) => d.type === 'photo')
        .map((d) => ({ key: d.key, label: d.label, photos: wo.evidence.filter((e) => e.checklistKey === d.key).map(photo) }))
        .filter((g) => g.photos.length),
      photos: wo.evidence.filter((e) => !e.checklistKey).map(photo),
      findings: wo.findings,
      recommendations: wo.recommendations,
      signedByName: wo.signedByName,
      signatureUrl: wo.signatureUrl,
      rating: wo.clientRating ? { score: wo.clientRating, comment: wo.clientRatingComment, ratedAt: wo.clientRatedAt } : null,
      canRate: wo.source === 'DIRECT' && !wo.clientRating,
      expiresAt: wo.reportTokenExpiresAt,
    };
  }

  async rate(token: string, dto: RatingDto) {
    const wo = await this.byToken(token);
    if (wo.source !== 'DIRECT') throw new ConflictException('Este trabajo se califica en Shotra');
    const comment = dto.comment?.trim() || null;
    // Una sola vez: solo si todavía no tiene calificación.
    const res = await this.prisma.workOrder.updateMany({
      where: { id: wo.id, clientRating: null },
      data: { clientRating: dto.score, clientRatingComment: comment, clientRatedAt: new Date() },
    });
    if (!res.count) throw new ConflictException('Este trabajo ya fue calificado. ¡Gracias!');
    return { score: dto.score, comment, ratedAt: new Date() };
  }
}
