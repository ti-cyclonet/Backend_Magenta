import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertSameOwner } from '../common/offline';
import { Point, editedPoint, sameAddress } from '../common/location';
import { CreateClientDto, ListClientsQuery, UpdateClientDto } from './dto/client.dto';

@Injectable()
export class ClientsService {
  constructor(private readonly prisma: PrismaService) {}

  list(technicianId: string, query: ListClientsQuery) {
    const where: Prisma.ClientWhereInput = { technicianId };
    if (!query.includeArchived) where.archivedAt = null;
    if (query.q) {
      where.OR = ['name', 'documentId', 'phone', 'email', 'address'].map((f) => ({
        [f]: { contains: query.q, mode: 'insensitive' },
      }));
    }
    return this.prisma.client.findMany({
      where,
      orderBy: { name: 'asc' },
      take: query.take ?? 50,
      skip: query.skip ?? 0,
      include: { _count: { select: { equipment: true, workOrders: true } } },
    });
  }

  async get(technicianId: string, id: string) {
    const client = await this.prisma.client.findFirst({
      where: { id, technicianId },
      include: {
        equipment: { where: { archivedAt: null }, orderBy: { name: 'asc' }, include: { type: true } },
        workOrders: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    return client;
  }

  /** Cliente del técnico o 404 (se usa también al crear equipos y OT). */
  async own(technicianId: string, id: string) {
    const client = await this.prisma.client.findFirst({ where: { id, technicianId } });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    return client;
  }

  async create(technicianId: string, dto: CreateClientDto) {
    if (dto.id) {
      const existing = assertSameOwner(await this.prisma.client.findUnique({ where: { id: dto.id } }), technicianId);
      if (existing) return existing;
    }
    return this.prisma.client.create({ data: { ...dto, technicianId } });
  }

  async update(technicianId: string, id: string, dto: UpdateClientDto) {
    const before = await this.own(technicianId, id);
    const { archived, id: _ignored, latitude: _lat, longitude: _lng, ...data } = dto;
    const point = editedPoint(dto, before.address);
    return this.prisma.$transaction(async (tx) => {
      const client = await tx.client.update({
        where: { id },
        data: { ...data, ...point, ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }) },
      });
      if (point) await this.moveOpenOrders(tx, before, client, point);
      return client;
    });
  }

  /**
   * Las órdenes abiertas en la dirección del cliente toman su nuevo punto. No
   * se tocan las que van a otra dirección ni las que tienen un punto propio.
   */
  private async moveOpenOrders(tx: Prisma.TransactionClient, before: Point, client: Point & { id: string; technicianId: string; address: string | null }, point: Point) {
    if (before.latitude === point.latitude && before.longitude === point.longitude) return;
    const open = await tx.workOrder.findMany({
      where: { clientId: client.id, technicianId: client.technicianId, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } },
      select: { id: true, address: true, latitude: true, longitude: true },
    });
    const ids = open
      .filter((o) => (!o.address || sameAddress(o.address, client.address))
        && (o.latitude == null || (o.latitude === before.latitude && o.longitude === before.longitude)))
      .map((o) => o.id);
    if (ids.length) await tx.workOrder.updateMany({ where: { id: { in: ids } }, data: { latitude: point.latitude, longitude: point.longitude } });
  }

  /** Se archiva, no se borra: sus equipos y OT siguen en la historia. */
  async archive(technicianId: string, id: string) {
    await this.own(technicianId, id);
    return this.prisma.client.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}
