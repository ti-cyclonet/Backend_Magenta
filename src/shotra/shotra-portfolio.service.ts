import { BadGatewayException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ShotraClient, ShotraError } from './shotra.client';

const STAGE: Record<string, string> = { BEFORE: 'Antes', DURING: 'Durante', AFTER: 'Después', DOCUMENT: 'Documento' };

/**
 * El técnico lleva una foto de una OT terminada a su portafolio de Shotra
 * (la elige él: el portafolio es público). Viaja la misma imagen de
 * Cloudinary con el título de la OT y el equipo; nunca datos del cliente.
 */
@Injectable()
export class ShotraPortfolioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shotra: ShotraClient,
  ) {}

  async add(technicianId: string, workOrderId: string, evidenceId: string) {
    const wo = await this.prisma.workOrder.findFirst({
      where: { id: workOrderId, technicianId },
      include: { technician: true, equipment: { include: { type: true } } },
    });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    if (wo.status !== 'COMPLETED') throw new ConflictException('Lleve fotos a Shotra cuando la orden esté terminada');
    const ev = await this.prisma.workOrderEvidence.findFirst({ where: { id: evidenceId, workOrderId } });
    if (!ev) throw new NotFoundException('Foto no encontrada');
    if (ev.shotraPortfolioAt) return { shotraPortfolioAt: ev.shotraPortfolioAt };

    const eq = wo.equipment;
    const description = [
      STAGE[ev.stage],
      eq ? [eq.type.name, [eq.brand, eq.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : null,
    ].filter(Boolean).join(' · ');
    try {
      await this.shotra.addToPortfolio({
        providerAuthorizaUserId: wo.technician.authorizaUserId,
        imageUrl: ev.url,
        title: wo.title,
        description: description || undefined,
      });
    } catch (err) {
      if (err instanceof ShotraError && err.code === 'NO_SHOTRA_PROFILE') {
        throw new ConflictException('Para tener portafolio, active Shotra con esta misma cuenta.');
      }
      if (err instanceof ShotraError && err.code === 'PORTFOLIO_FULL') {
        throw new ConflictException('Su portafolio de Shotra ya tiene 10 fotos. Quite alguna en Shotra para agregar esta.');
      }
      throw new BadGatewayException('Shotra no respondió. Intente de nuevo en un momento.');
    }
    const updated = await this.prisma.workOrderEvidence.update({ where: { id: ev.id }, data: { shotraPortfolioAt: new Date() } });
    return { shotraPortfolioAt: updated.shotraPortfolioAt };
  }
}
