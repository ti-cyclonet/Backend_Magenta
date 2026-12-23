import { costsOf, partOrderView, statusFromInout } from './part-order-rules';
import { InoutRejection, InoutUnavailable } from './inout.client';
import { PartsService } from './parts.service';

const order = {
  id: 'p', workOrderId: 'wo', buyerId: 'ana', storeId: 't1', storeSlug: 'frio', storeName: 'Frío Caribe', orderCode: 'P-1', trackingToken: 'tok',
  items: [{ name: 'Capacitor', quantity: 2, unitPrice: 28000, subtotal: 56000 }], deliveryFee: 12000, total: 68000, checkedAt: null,
} as any;

describe('costos de un repuesto recibido', () => {
  it('un renglón por artículo y el domicilio aparte; suman el total', () => {
    const costs = costsOf(order);
    expect(costs.map((c) => [c.kind, c.description, c.quantity, c.unitCost, c.total])).toEqual([
      ['PARTS', 'Capacitor', 2, 28000, 56000], ['TRANSPORT', 'Domicilio de Frío Caribe', 1, 12000, 12000],
    ]);
    expect(costs.every((c) => c.addedById === 'ana' && c.workOrderId === 'wo')).toBe(true);
  });
  it('si el almacén cambió el total, vale lo pagado en un solo renglón', () => {
    expect(costsOf({ ...order, total: 60000 }).map((c) => c.total)).toEqual([48000, 12000]);
  });
  it('sin domicilio ni valor no deja renglones en cero', () => {
    expect(costsOf({ ...order, items: [], deliveryFee: 0, total: 0 })).toEqual([]);
  });
});

it('estados de InOut', () => {
  expect(['CONFIRMED', 'IN_PRODUCTION', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'INVOICED', 'CANCELLED'].map(statusFromInout))
    .toEqual(['ORDERED', 'ORDERED', 'READY', 'ON_THE_WAY', 'RECEIVED', 'RECEIVED', 'CANCELLED']);
});

it('el seguimiento es solo de quien compró', () => {
  expect(partOrderView(order, 'ana').trackingUrl).toContain('/marketplace/frio/pedido/tok');
  const company = partOrderView(order, 'empresa');
  expect(company.trackingUrl).toBeNull();
  expect(JSON.stringify(company)).not.toContain('tok"');
});

describe('buscador por ciudad', () => {
  const service = (city: string | null, answer: () => Promise<any>) =>
    new PartsService({ technician: { findUniqueOrThrow: async () => ({ city }) } } as any, { availability: jest.fn(answer) } as any);
  const stores = (inCity: number, largestCity: number) => async () => ({ inCity, largestCity });

  it('se enciende con un almacén en su ciudad', async () => {
    expect(await service('Cali', stores(1, 1)).availability('x')).toEqual({ enabled: true });
    expect(await service('Cali', stores(0, 9)).availability('x')).toEqual({ enabled: false });
  });
  it('el mínimo se puede subir con PARTS_MIN_STORES', async () => {
    process.env.PARTS_MIN_STORES = '3';
    try {
      expect(await service('Cali', stores(2, 2)).availability('x')).toEqual({ enabled: false });
      expect(await service('Cali', stores(3, 3)).availability('x')).toEqual({ enabled: true });
    } finally { delete process.env.PARTS_MIN_STORES; }
  });
  it('sin ciudad en el perfil basta con que alguna los tenga', async () =>
    expect(await service(null, stores(0, 1)).availability('x')).toEqual({ enabled: true }));
  it('si InOut no responde, queda apagado y no falla', async () =>
    expect(await service('Cali', async () => { throw new InoutUnavailable(false, 'x'); }).availability('x')).toEqual({ enabled: false }));
});

describe('enviar el pedido', () => {
  const dto = { id: 'p', storeId: 't1', items: [], fulfillment: 'PICKUP', paymentPlan: 'CONTRA_ENTREGA', expectedTotal: 1, name: 'Ana', phone: '300' } as any;
  const setup = (error: Error) => {
    let row: any = null;
    const prisma = {
      workOrder: { findFirst: async () => ({ id: 'wo', technicianId: 'ana', status: 'IN_PROGRESS' }) },
      partOrder: {
        findUnique: async () => row,
        create: async ({ data }: any) => (row = { status: 'SENDING', trackingToken: null, ...data }),
        deleteMany: async () => { row = null; return { count: 1 }; },
      },
    };
    const inout = {
      quote: async () => ({ store: { id: 't1', name: 'Frío' }, items: [], delivery: {}, deliveryFee: 0, total: 1 }),
      order: async () => { throw error; },
    };
    return { service: new PartsService(prisma as any, inout as any), row: () => row };
  };

  it('un rechazo del almacén no deja rastro y dice por qué', async () => {
    const { service, row } = setup(new InoutRejection(409, 'PRICE_CHANGED'));
    await expect(service.create('ana', 'wo', dto, {})).rejects.toMatchObject({ response: { code: 'PRICE_CHANGED' } });
    expect(row()).toBeNull();
  });
  it('si la respuesta se pierde, queda por confirmar', async () => {
    const { service, row } = setup(new InoutUnavailable(true, 'TimeoutError'));
    await expect(service.create('ana', 'wo', dto, {})).resolves.toMatchObject({ status: 'SENDING', mine: true });
    expect(row().status).toBe('SENDING');
  });
  it('si no alcanzó a salir, no queda pedido', async () => {
    const { service, row } = setup(new InoutUnavailable(false, 'ECONNREFUSED'));
    await expect(service.create('ana', 'wo', dto, {})).rejects.toMatchObject({ status: 503 });
    expect(row()).toBeNull();
  });
});
