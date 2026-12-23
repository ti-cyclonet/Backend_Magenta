import { PartOrder, PartOrderStatus, Prisma } from '@prisma/client';

/** Pedidos que todavía pueden cambiar en el almacén. */
export const OPEN_PART_STATUSES: PartOrderStatus[] = ['SENDING', 'ORDERED', 'READY', 'ON_THE_WAY'];

/** Estado del pedido en InOut → estado que ve el técnico. */
export function statusFromInout(status: string): PartOrderStatus {
  switch (status) {
    case 'READY': return 'READY';
    case 'OUT_FOR_DELIVERY': return 'ON_THE_WAY';
    case 'DELIVERED':
    case 'INVOICED': return 'RECEIVED';
    case 'CANCELLED': return 'CANCELLED';
    default: return 'ORDERED';
  }
}

interface Item { name: string; quantity: number; unitPrice: number; subtotal: number }

/**
 * Costos que deja un pedido recibido: un renglón por artículo y el domicilio
 * como desplazamiento. Suman exactamente el total pagado; si el almacén cambió
 * el total del pedido, va en un solo renglón.
 */
export function costsOf(order: Pick<PartOrder, 'workOrderId' | 'buyerId' | 'storeName' | 'orderCode' | 'items' | 'deliveryFee' | 'total'>): Prisma.WorkOrderCostCreateManyInput[] {
  const base = { workOrderId: order.workOrderId, addedById: order.buyerId };
  const items = (Array.isArray(order.items) ? order.items : []) as unknown as Item[];
  const goods = Math.round((order.total - order.deliveryFee) * 100) / 100;
  const exact = items.length > 0
    && Math.abs(items.reduce((sum, i) => sum + i.subtotal, 0) - goods) < 0.5
    && items.every((i) => Math.abs(i.quantity * i.unitPrice - i.subtotal) < 0.5);
  const parts = exact
    ? items.map((i) => ({ description: i.name.slice(0, 200), quantity: i.quantity, unitCost: i.unitPrice, total: i.subtotal }))
    : [{ description: `Repuestos de ${order.storeName}${order.orderCode ? ` (${order.orderCode})` : ''}`.slice(0, 200), quantity: 1, unitCost: goods, total: goods }];
  return [
    ...parts.filter((p) => p.total > 0).map((p) => ({ ...base, kind: 'PARTS' as const, ...p })),
    ...(order.deliveryFee > 0
      ? [{ ...base, kind: 'TRANSPORT' as const, description: `Domicilio de ${order.storeName}`.slice(0, 200), quantity: 1, unitCost: order.deliveryFee, total: order.deliveryFee }]
      : []),
  ];
}

const INOUT_APP = () => (process.env.INOUT_APP_URL || 'https://app.cyclonet.com.co').replace(/\/+$/, '');

export const storeUrl = (store: { id: string; slug?: string | null }) => `${INOUT_APP()}/marketplace/${encodeURIComponent(store.slug || store.id)}`;

/** Lo que ve quien consulta la orden. El seguimiento lleva la dirección y el pago: solo para quien compró. */
export function partOrderView(o: PartOrder, viewerId: string) {
  const { trackingToken, storeSlug, storeId, checkedAt: _checked, buyerId, ...rest } = o;
  const mine = buyerId === viewerId;
  return {
    ...rest,
    mine,
    trackingUrl: mine && trackingToken ? `${storeUrl({ id: storeId, slug: storeSlug })}/pedido/${trackingToken}` : null,
  };
}
