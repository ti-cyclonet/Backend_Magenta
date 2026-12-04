import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertSameOwner } from '../common/offline';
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
    await this.own(technicianId, id);
    const { archived, id: _ignored, ...data } = dto;
    return this.prisma.client.update({
      where: { id },
      data: { ...data, ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }) },
    });
  }

  /** Se archiva, no se borra: sus equipos y OT siguen en la historia. */
  async archive(technicianId: string, id: string) {
    await this.own(technicianId, id);
    return this.prisma.client.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}
