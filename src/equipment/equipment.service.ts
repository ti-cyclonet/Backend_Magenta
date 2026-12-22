import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ClientsService } from '../clients/clients.service';
import { assertSameOwner } from '../common/offline';
import { CreateEquipmentDto, ListEquipmentQuery, UpdateEquipmentDto } from './dto/equipment.dto';
import { attributeErrors } from './equipment-template';
import { EquipmentTypesService } from './equipment-types.service';

const date = (v?: string | null) => (v === undefined ? undefined : v === null ? null : new Date(v));

@Injectable()
export class EquipmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: ClientsService,
    private readonly types: EquipmentTypesService,
  ) {}

  list(technicianId: string, query: ListEquipmentQuery) {
    const where: Prisma.EquipmentWhereInput = { technicianId };
    if (!query.includeArchived) where.archivedAt = null;
    if (query.clientId) where.clientId = query.clientId;
    if (query.typeId) where.typeId = query.typeId;
    if (query.status) where.status = query.status;
    if (query.dueBefore) where.nextMaintenanceAt = { lte: new Date(query.dueBefore) };
    if (query.q) {
      where.OR = ['name', 'brand', 'model', 'serial', 'location'].map((f) => ({
        [f]: { contains: query.q, mode: 'insensitive' },
      }));
    }
    return this.prisma.equipment.findMany({
      where,
      orderBy: query.dueBefore ? { nextMaintenanceAt: 'asc' } : { name: 'asc' },
      take: query.take ?? 50,
      skip: query.skip ?? 0,
      include: { client: { select: { id: true, name: true } }, type: { select: { id: true, name: true, icon: true } } },
    });
  }

  /** Hoja de vida: datos del equipo, su tipo y sus últimas OT. */
  async get(technicianId: string, id: string) {
    const equipment = await this.prisma.equipment.findFirst({
      where: { id, technicianId },
      include: {
        client: true,
        type: true,
        maintenancePlan: { include: { assignedTechnician: { select: { id: true, displayName: true } } } },
        workOrders: {
          orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
          take: 30,
          select: {
            id: true, code: true, kind: true, status: true, title: true, findings: true,
            scheduledAt: true, completedAt: true, chargedAmount: true,
          },
        },
      },
    });
    if (!equipment) throw new NotFoundException('Equipo no encontrado');
    return equipment;
  }

  async own(technicianId: string, id: string) {
    const equipment = await this.prisma.equipment.findFirst({ where: { id, technicianId }, include: { type: true } });
    if (!equipment) throw new NotFoundException('Equipo no encontrado');
    return equipment;
  }

  async create(technicianId: string, dto: CreateEquipmentDto) {
    if (dto.id) {
      const existing = assertSameOwner(await this.prisma.equipment.findUnique({ where: { id: dto.id } }), technicianId);
      if (existing) return existing;
    }
    await this.clients.own(technicianId, dto.clientId);
    const type = await this.types.visible(technicianId, dto.typeId);
    this.checkAttributes(type.fields, dto.attributes);

    const { attributes, installedAt, nextMaintenanceAt, ...rest } = dto;
    return this.prisma.equipment.create({
      data: {
        ...rest,
        technicianId,
        attributes: (attributes ?? {}) as Prisma.InputJsonValue,
        installedAt: date(installedAt),
        nextMaintenanceAt: date(nextMaintenanceAt),
      },
    });
  }

  async update(technicianId: string, id: string, dto: UpdateEquipmentDto) {
    const current = await this.own(technicianId, id);
    if (dto.clientId && dto.clientId !== current.clientId) await this.clients.own(technicianId, dto.clientId);
    const type = dto.typeId && dto.typeId !== current.typeId ? await this.types.visible(technicianId, dto.typeId) : current.type;
    // Al cambiar de tipo, los atributos que queden deben servir para el tipo nuevo.
    const attributes = dto.attributes ?? (dto.typeId ? (current.attributes as Record<string, unknown>) : undefined);
    if (attributes) this.checkAttributes(type.fields, attributes);

    const { archived, id: _ignored, installedAt, nextMaintenanceAt, attributes: _a, ...rest } = dto;
    return this.prisma.equipment.update({
      where: { id },
      data: {
        ...rest,
        ...(attributes ? { attributes: attributes as Prisma.InputJsonValue } : {}),
        installedAt: date(installedAt),
        nextMaintenanceAt: date(nextMaintenanceAt),
        ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }),
      },
    });
  }

  async archive(technicianId: string, id: string) {
    await this.own(technicianId, id);
    return this.prisma.equipment.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  private checkAttributes(fields: Prisma.JsonValue, attributes?: Record<string, unknown>) {
    const errors = attributeErrors(fields, attributes ?? {});
    if (errors.length) throw new BadRequestException(errors);
  }
}
