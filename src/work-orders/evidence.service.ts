import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { WorkOrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { visibleTo } from '../team/order-access';
import { photoItem } from '../equipment/equipment-template';
import { EvidenceDto } from './dto/work-order.dto';

/** Fotos por OT: suficiente para antes, durante, después y el checklist. */
export const MAX_EVIDENCE_PER_ORDER = 30;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_SIGNATURE_BYTES = 512 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|png|webp|heic|heif)$/;

/** El margen para la hora del teléfono, igual que en el cierre. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** En una OT cerrada (terminada o cancelada) ya no se cambian fotos ni firma. */
const LOCKED: WorkOrderStatus[] = ['COMPLETED', 'CANCELLED'];

export interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/**
 * Evidencias de la OT (fotos de antes, durante y después) y firma del
 * cliente. Los archivos van a Cloudinary; aquí quedan la URL y su id.
 */
@Injectable()
export class EvidenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private async openOrder(technicianId: string, workOrderId: string) {
    const wo = await this.prisma.workOrder.findFirst({
      where: { id: workOrderId, ...visibleTo(technicianId) },
      include: { equipment: { include: { type: true } } },
    });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    if (LOCKED.includes(wo.status)) {
      throw new ConflictException(
        wo.status === 'COMPLETED'
          ? 'La orden ya está terminada: no se pueden cambiar sus fotos ni la firma'
          : 'La orden está cancelada',
      );
    }
    return wo;
  }

  async add(technicianId: string, workOrderId: string, dto: EvidenceDto, file: UploadedImage | undefined) {
    // Reintento por mala señal: si ya se guardó, se devuelve tal cual.
    const existing = await this.prisma.workOrderEvidence.findUnique({ where: { id: dto.id } });
    if (existing) {
      if (existing.workOrderId !== workOrderId) throw new ConflictException('Ese id ya está en uso');
      await this.openOrder(technicianId, workOrderId).catch((err) => {
        // Una orden ya cerrada igual devuelve su foto (el reintento llegó tarde).
        if (!(err instanceof ConflictException)) throw err;
      });
      return existing;
    }

    assertImage(file, MAX_PHOTO_BYTES, 'La foto');
    const wo = await this.openOrder(technicianId, workOrderId);

    if (dto.checklistKey && !photoItem(wo.equipment?.type.checklist, dto.checklistKey)) {
      throw new BadRequestException('Ese ítem del checklist no lleva foto');
    }
    const takenAt = dto.takenAt ? new Date(dto.takenAt) : null;
    if (takenAt && takenAt.getTime() > Date.now() + CLOCK_SKEW_MS) {
      throw new BadRequestException('La hora de la foto no puede estar en el futuro');
    }
    const count = await this.prisma.workOrderEvidence.count({ where: { workOrderId } });
    if (count >= MAX_EVIDENCE_PER_ORDER) {
      throw new BadRequestException(`Cada orden admite hasta ${MAX_EVIDENCE_PER_ORDER} fotos`);
    }

    const stored = await this.storage.uploadImage(
      file!.buffer,
      `magenta/evidencias/${wo.technicianId}/${workOrderId}/${dto.id}`,
    );
    try {
      return await this.prisma.workOrderEvidence.create({
        data: {
          id: dto.id,
          workOrderId,
          stage: dto.stage ?? 'AFTER',
          url: stored.url,
          publicId: stored.publicId,
          checklistKey: dto.checklistKey ?? null,
          caption: dto.caption?.trim() || null,
          takenAt,
        },
      });
    } catch (err) {
      // Dos subidas simultáneas con el mismo id: gana la primera.
      const again = await this.prisma.workOrderEvidence.findUnique({ where: { id: dto.id } });
      if (again?.workOrderId === workOrderId) return again;
      throw err;
    }
  }

  async remove(technicianId: string, workOrderId: string, evidenceId: string) {
    await this.openOrder(technicianId, workOrderId);
    const ev = await this.prisma.workOrderEvidence.findFirst({ where: { id: evidenceId, workOrderId } });
    if (!ev) return { deleted: false };
    await this.prisma.workOrderEvidence.delete({ where: { id: ev.id } });
    await this.storage.remove(ev.publicId);
    return { deleted: true };
  }

  /**
   * Firma del cliente (PNG dibujado en la pantalla). Se guarda con un id fijo
   * por OT: volver a firmar la reemplaza. El nombre de quien firma va en el cierre.
   */
  async setSignature(technicianId: string, workOrderId: string, file: UploadedImage | undefined) {
    assertImage(file, MAX_SIGNATURE_BYTES, 'La firma');
    const wo = await this.openOrder(technicianId, workOrderId);
    const stored = await this.storage.uploadImage(
      file!.buffer,
      `magenta/firmas/${wo.technicianId}/${workOrderId}`,
      { overwrite: true, invalidate: true, transformation: undefined },
    );
    await this.prisma.workOrder.update({ where: { id: workOrderId }, data: { signatureUrl: stored.url } });
    return { signatureUrl: stored.url };
  }
}

export function assertImage(file: UploadedImage | undefined, maxBytes: number, what: string): void {
  if (!file?.buffer?.length) throw new BadRequestException(`${what} no llegó. Intente de nuevo.`);
  if (!IMAGE_TYPES.test(file.mimetype)) throw new BadRequestException(`${what} debe ser una imagen (JPG, PNG o WebP)`);
  if (file.size > maxBytes) {
    throw new BadRequestException(`${what} pesa más de ${String(maxBytes / 1024 / 1024).replace('.', ',')} MB`);
  }
}
