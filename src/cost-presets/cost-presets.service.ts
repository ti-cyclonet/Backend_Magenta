import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { assertSameOwner } from '../common/offline';
import { CostPresetDto, UpdateCostPresetDto } from './cost-preset.dto';

/** Suficientes para visita, mano de obra, repuestos y desplazamientos habituales. */
export const MAX_PRESETS = 100;
const KIND_ORDER = ['LABOR', 'PARTS', 'TRANSPORT', 'OTHER'];

/**
 * Precios frecuentes del técnico. Solo sugieren: al agregar un costo a una OT
 * se copian sus valores, que se pueden cambiar; editar un precio no cambia
 * los costos ya registrados.
 */
@Injectable()
export class CostPresetsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(technicianId: string) {
    const list = await this.prisma.costPreset.findMany({ where: { technicianId }, orderBy: { description: 'asc' } });
    return list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  }

  async create(technicianId: string, dto: CostPresetDto) {
    if (dto.id) {
      const existing = assertSameOwner(await this.prisma.costPreset.findUnique({ where: { id: dto.id } }), technicianId);
      if (existing) return existing;
    }
    const count = await this.prisma.costPreset.count({ where: { technicianId } });
    if (count >= MAX_PRESETS) throw new BadRequestException(`Puede guardar hasta ${MAX_PRESETS} precios`);
    return this.prisma.costPreset.create({
      data: {
        id: dto.id,
        technicianId,
        kind: dto.kind,
        description: dto.description.trim(),
        quantity: dto.quantity ?? 1,
        unitCost: dto.unitCost,
      },
    });
  }

  async update(technicianId: string, id: string, dto: UpdateCostPresetDto) {
    await this.own(technicianId, id);
    return this.prisma.costPreset.update({
      where: { id },
      data: { ...dto, ...(dto.description !== undefined ? { description: dto.description.trim() } : {}) },
    });
  }

  /** Borrar dos veces (reenvío) no falla. */
  async remove(technicianId: string, id: string) {
    const { count } = await this.prisma.costPreset.deleteMany({ where: { id, technicianId } });
    return { deleted: count > 0 };
  }

  private async own(technicianId: string, id: string) {
    const preset = await this.prisma.costPreset.findFirst({ where: { id, technicianId } });
    if (!preset) throw new NotFoundException('Precio no encontrado');
    return preset;
  }
}
