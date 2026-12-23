import {
  BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PartOrder, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { visibleTo } from '../team/order-access';
import { isClosed } from '../work-orders/work-order-rules';
import { InoutClient, InoutOrder, InoutRejection, InoutUnavailable, PartQuote } from './inout.client';
import { CreatePartOrderDto, PartQuoteDto, SearchPartsQuery } from './parts.dto';
import { costsOf, OPEN_PART_STATUSES, partOrderView, statusFromInout, storeUrl } from './part-order-rules';

/** Almacenes con existencias que debe tener una ciudad para mostrar el buscador. */
const minStores = () => {
  const n = Number(process.env.PARTS_MIN_STORES);
  return Number.isInteger(n) && n > 0 ? n : 1;
};
const AVAILABILITY_TTL_MS = 10 * 60 * 1000;
/** Apagado se vuelve a mirar pronto: un almacén nuevo se ve al minuto. */
const OFF_TTL_MS = 60 * 1000;
/** Pasado este tiempo, un envío que el almacén no tiene no llegó. */
const SENDING_GRACE_MS = 2 * 60 * 1000;
/** Un pedido que el almacén nunca cierra se deja de consultar solo. */
const POLL_DAYS = 60;

/** Lo que dice InOut, para el técnico: qué pasó y qué hacer. */
const REJECTIONS: Record<string, string> = {
  UNAVAILABLE: 'Este almacén ya no recibe pedidos desde Magenta. Busque el repuesto en otro.',
  ITEM_GONE: 'Uno de los repuestos ya no está a la venta. Búsquelo de nuevo.',
  CLOSED: 'El almacén está cerrado en este momento. Intente en su horario de atención.',
  NO_STOCK: 'El almacén ya no tiene esa cantidad. Revise las existencias.',
  DELIVERY: 'El almacén no hace esa entrega. Elija otra forma de recibirlo.',
  PAYMENT: 'El almacén no ofrece esa forma de pago para este pedido. Elija otra.',
  PRICE_CHANGED: 'El valor cambió. Revise el nuevo total antes de pedir.',
  REJECTED: 'El almacén no pudo recibir el pedido. Llámelo o elija otro.',
};

/**
 * Repuestos: el técnico compra desde una orden a almacenes que usan InOut. El
 * pedido vive en InOut; al recibirlo, su valor entra una sola vez como costo de
 * la orden. Si InOut falla, la orden funciona igual.
 */
@Injectable()
export class PartsService {
  private readonly logger = new Logger(PartsService.name);
  private readonly availabilityCache = new Map<string, { enabled: boolean; until: number }>();

  constructor(private readonly prisma: PrismaService, private readonly inout: InoutClient) {}

  private fail(err: unknown): never {
    if (err instanceof HttpException) throw err;
    if (err instanceof InoutRejection) {
      throw new ConflictException({ statusCode: 409, code: err.code, message: REJECTIONS[err.code] ?? REJECTIONS.REJECTED });
    }
    if (err instanceof InoutUnavailable) this.logger.warn(err.message);
    else this.logger.error(err);
    throw new ServiceUnavailableException('No pudimos consultar los almacenes. Intente en unos minutos; su orden sigue igual.');
  }

  /**
   * ¿Se muestra «Buscar repuesto»? Se enciende solo por ciudad, cuando hay
   * suficientes almacenes con existencias. Si el técnico no dijo su ciudad,
   * basta con que alguna los tenga.
   */
  async availability(technicianId: string): Promise<{ enabled: boolean }> {
    const { city } = await this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId }, select: { city: true } });
    const key = (city || '').trim().toLowerCase();
    const cached = this.availabilityCache.get(key);
    if (cached && cached.until > Date.now()) return { enabled: cached.enabled };
    let enabled = cached?.enabled ?? false;
    let ttl = AVAILABILITY_TTL_MS;
    try {
      const { inCity, largestCity } = await this.inout.availability(key ? city : null);
      enabled = (key ? inCity : largestCity) >= minStores();
      if (!enabled) ttl = OFF_TTL_MS;
    } catch (err) {
      this.logger.warn((err as Error).message);
      ttl = OFF_TTL_MS; // InOut caído: se conserva lo último que se supo
    }
    if (this.availabilityCache.size > 500) this.availabilityCache.clear();
    this.availabilityCache.set(key, { enabled, until: Date.now() + ttl });
    return { enabled };
  }

  async search(technicianId: string, query: SearchPartsQuery) {
    if (!query.storeId && (query.q ?? '').trim().length < 2) throw new BadRequestException('Escriba al menos 2 letras del repuesto');
    const { city } = await this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId }, select: { city: true } });
    return this.inout.search({ q: query.q?.trim(), storeId: query.storeId, city }).catch((e) => this.fail(e));
  }

  async quote(dto: PartQuoteDto) {
    const quote = await this.inout.quote(dto).catch((e) => this.fail(e));
    const url = storeUrl(quote.store);
    return { ...quote, links: { terms: `${url}?legal=terms`, habeasData: `${url}?legal=habeasData` } };
  }

  /** Orden visible para el técnico; si no, 404. */
  private async order(technicianId: string, workOrderId: string) {
    const wo = await this.prisma.workOrder.findFirst({ where: { id: workOrderId, ...visibleTo(technicianId) } });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    return wo;
  }

  /**
   * Pide al almacén. Primero se guarda el envío y luego se llama a InOut: si la
   * respuesta se pierde, el pedido no queda huérfano (se confirma después) ni se
   * repite (el id es la referencia en InOut).
   */
  async create(technicianId: string, workOrderId: string, dto: CreatePartOrderDto, meta: { ip?: string; userAgent?: string }) {
    const wo = await this.order(technicianId, workOrderId);
    const existing = await this.prisma.partOrder.findUnique({ where: { id: dto.id } });
    if (existing) {
      if (existing.buyerId !== technicianId || existing.workOrderId !== workOrderId) throw new ConflictException('Ese id ya está en uso');
      if (existing.status !== 'SENDING') return partOrderView(existing, technicianId);
    } else if (isClosed(wo.status)) {
      throw new ConflictException('La orden ya está cerrada. Agregue el repuesto como costo.');
    }

    const address = dto.fulfillment === 'DELIVERY' ? (dto.toJobSite ? wo.address : dto.address)?.trim() : undefined;
    if (!dto.fulfillment) throw new BadRequestException('Elija cómo recibe el repuesto');
    if (dto.fulfillment === 'DELIVERY' && (address?.length ?? 0) < 5) throw new BadRequestException('Escriba la dirección de entrega');

    const quote: PartQuote = await this.inout.quote({
      storeId: dto.storeId, items: dto.items, fulfillment: dto.fulfillment, deliveryZone: dto.deliveryZone,
    }).catch((e) => this.fail(e));
    if (!existing) {
      try {
        await this.prisma.partOrder.create({
          data: {
            id: dto.id, workOrderId, buyerId: technicianId,
            storeId: quote.store.id, storeSlug: quote.store.slug, storeName: quote.store.name, storeNit: quote.store.nit || null,
            storePhone: quote.store.phone || quote.store.whatsapp, storeAddress: quote.delivery.pickupAddress || quote.store.address || null,
            fulfillment: dto.fulfillment, paymentPlan: dto.paymentPlan,
            items: quote.items.map(({ name, quantity, unitPrice, subtotal }) => ({ name, quantity, unitPrice, subtotal })),
            deliveryFee: quote.deliveryFee ?? 0, total: quote.total,
          },
        });
      } catch (err) {
        // El mismo envío llegó dos veces a la vez: InOut también responde el mismo pedido.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      }
    }

    try {
      const sent = await this.inout.order({
        ref: dto.id, storeId: dto.storeId, items: dto.items.map(({ itemType, itemId, quantity }) => ({ itemType, itemId, quantity })),
        fulfillment: dto.fulfillment, deliveryZone: dto.deliveryZone, paymentPlan: dto.paymentPlan, expectedTotal: dto.expectedTotal,
        customerName: dto.name.trim(), customerPhone: dto.phone.trim(), customerAddress: address,
        ...(dto.fulfillment === 'DELIVERY' && dto.toJobSite && wo.latitude != null && wo.longitude != null
          ? { latitude: wo.latitude, longitude: wo.longitude } : {}),
        notes: dto.notes?.trim() || undefined,
        acceptedAt: new Date().toISOString(), termsVersion: dto.termsVersion, habeasDataVersion: dto.habeasDataVersion,
        ipAddress: meta.ip?.slice(0, 64), userAgent: meta.userAgent?.slice(0, 500),
      });
      await this.apply(dto.id, sent);
    } catch (err) {
      const unsent = err instanceof InoutRejection || (err instanceof InoutUnavailable && !err.sent);
      if (unsent) await this.prisma.partOrder.deleteMany({ where: { id: dto.id, status: 'SENDING' } });
      if (err instanceof InoutUnavailable && err.sent) {
        // Puede haber llegado: se muestra «por confirmar» y se consulta sola.
        this.logger.warn(`Pedido ${dto.id} sin respuesta: ${err.message}`);
      } else this.fail(err);
    }
    const saved = await this.prisma.partOrder.findUnique({ where: { id: dto.id } });
    if (!saved) throw new ConflictException('El almacén no pudo recibir el pedido. Intente de nuevo.');
    return partOrderView(saved, technicianId);
  }

  /** Repuestos de la orden, con el estado que tienen ahora en el almacén. Si InOut no responde, lo último que se supo. */
  async list(technicianId: string, workOrderId: string) {
    const wo = await this.order(technicianId, workOrderId);
    const where: Prisma.PartOrderWhereInput = { workOrderId, ...(wo.technicianId === technicianId ? {} : { buyerId: technicianId }) };
    const open = await this.prisma.partOrder.findMany({ where: { ...where, status: { in: OPEN_PART_STATUSES } }, take: 100 });
    await this.sync(open);
    const rows = await this.prisma.partOrder.findMany({ where, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => partOrderView(r, technicianId));
  }

  /** «Ya lo recibí»: suma el costo, aunque el almacén no lo haya marcado. Repetirlo no duplica. */
  async receive(technicianId: string, workOrderId: string, id: string) {
    await this.order(technicianId, workOrderId);
    const row = await this.prisma.partOrder.findFirst({ where: { id, workOrderId, buyerId: technicianId } });
    if (!row) throw new NotFoundException('Pedido no encontrado');
    if (OPEN_PART_STATUSES.includes(row.status)) await this.sync([row]);
    const now = await this.prisma.partOrder.findUnique({ where: { id } });
    if (!now) throw new ConflictException('El pedido no llegó al almacén. Hágalo de nuevo.');
    if (now.status === 'CANCELLED') throw new ConflictException('El almacén canceló este pedido. Si ya lo tiene, agréguelo como costo.');
    if (now.status === 'SENDING') throw new ConflictException('Todavía estamos confirmando el pedido con el almacén. Intente en unos minutos.');
    if (now.status !== 'RECEIVED') await this.close(id, 'RECEIVED');
    return partOrderView(await this.prisma.partOrder.findUniqueOrThrow({ where: { id } }), technicianId);
  }

  /** Cada 15 minutos, los pedidos abiertos: el costo entra aunque nadie abra la orden. */
  @Cron('*/15 * * * *')
  async review() {
    const rows = await this.prisma.partOrder.findMany({
      where: { status: { in: OPEN_PART_STATUSES }, createdAt: { gt: new Date(Date.now() - POLL_DAYS * 86_400_000) } },
      orderBy: { checkedAt: { sort: 'asc', nulls: 'first' } },
      take: 100,
    });
    await this.sync(rows);
  }

  private async sync(rows: PartOrder[]) {
    if (!rows.length) return;
    let found: InoutOrder[];
    try {
      found = await this.inout.status(rows.map((r) => r.id));
    } catch (err) {
      this.logger.warn(`No se consultaron los pedidos de repuestos: ${(err as Error).message}`);
      return;
    }
    const byRef = new Map(found.map((o) => [o.ref, o]));
    for (const row of rows) {
      const order = byRef.get(row.id);
      if (order) await this.apply(row.id, order);
      // Nunca llegó al almacén: no hay pedido.
      else if (row.status === 'SENDING' && Date.now() - row.updatedAt.getTime() > SENDING_GRACE_MS) {
        await this.prisma.partOrder.deleteMany({ where: { id: row.id, status: 'SENDING' } });
      }
    }
  }

  /** Copia el estado del almacén. Un pedido ya recibido o cancelado no cambia. */
  private async apply(id: string, order: InoutOrder) {
    const status = statusFromInout(order.status);
    const data: Prisma.PartOrderUpdateManyMutationInput = {
      orderCode: order.orderCode,
      trackingToken: order.trackingToken,
      items: order.items as unknown as Prisma.InputJsonValue,
      deliveryFee: order.deliveryFee,
      total: order.total,
      balanceDue: order.balanceDue,
      depositDeadline: order.depositDeadline ? new Date(order.depositDeadline) : null,
      checkedAt: new Date(),
    };
    if (status === 'RECEIVED' || status === 'CANCELLED') return this.close(id, status, data);
    await this.prisma.partOrder.updateMany({ where: { id, status: { in: OPEN_PART_STATUSES } }, data: { ...data, status } });
  }

  /** Cierra el pedido una sola vez; si se recibió, en la misma transacción entra el costo. */
  private async close(id: string, status: 'RECEIVED' | 'CANCELLED', data: Prisma.PartOrderUpdateManyMutationInput = {}) {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.partOrder.updateMany({
        where: { id, status: { in: OPEN_PART_STATUSES } },
        data: { ...data, status, ...(status === 'RECEIVED' ? { receivedAt: now } : { cancelledAt: now }) },
      });
      if (!count || status === 'CANCELLED') return;
      const row = await tx.partOrder.findUniqueOrThrow({ where: { id }, include: { workOrder: { select: { status: true } } } });
      // En una orden cancelada no se registran costos.
      if (row.workOrder.status !== 'CANCELLED') await tx.workOrderCost.createMany({ data: costsOf(row) });
    });
  }
}
