import { Subject } from 'rxjs';
import { ShotraBridgeService } from './shotra-bridge.service';
import { ShotraContractDto } from './shotra-contract.dto';

const PROVIDER = '11111111-1111-4111-8111-111111111111';
const REQUESTER = '22222222-2222-4222-8222-222222222222';
const CONTRACT = '33333333-3333-4333-8333-333333333333';

const contract = (over: Partial<ShotraContractDto> = {}): ShotraContractDto => ({
  contractId: CONTRACT,
  code: 'SHO-00042',
  agreedPrice: 150000,
  currency: 'COP',
  provider: { authorizaUserId: PROVIDER },
  requester: { authorizaUserId: REQUESTER, name: 'Marta Gómez', phone: '3001234567' },
  request: { title: 'Arreglar el aire', description: 'No enfría', category: 'Aires acondicionados', address: 'Cra 45 # 26-85', scheduledAt: '2026-12-10T14:00:00.000Z' },
  ...over,
});

function setup(opts: { technician?: any; client?: any; wo?: any; shotraFails?: boolean; types?: any[]; equipment?: any[] } = {}) {
  const updates: any[] = [];
  const prisma: any = {
    technician: { findUnique: jest.fn(async () => (opts.technician === undefined ? { id: 'tech-1', authorizaUserId: PROVIDER } : opts.technician)) },
    client: {
      findUnique: jest.fn(async () => opts.client ?? null),
      findUniqueOrThrow: jest.fn(async () => opts.client),
      create: jest.fn(async (args) => ({ id: 'client-1', address: null, latitude: null, longitude: null, ...args.data })),
      update: jest.fn(async () => ({})),
    },
    equipmentType: {
      findMany: jest.fn(async (args?: any) => {
        const all = opts.types ?? [
          { id: 't-aire', key: 'aire-acondicionado', name: 'Aire acondicionado', icon: 'snow', technicianId: null },
          { id: 't-otro', key: 'otro', name: 'Otro', icon: 'tools', technicianId: null },
        ];
        const keys: string[] | undefined = args?.where?.key?.in;
        return keys ? all.filter((t) => keys.includes(t.key)) : all;
      }),
    },
    equipment: {
      findMany: jest.fn(async () => opts.equipment ?? []),
      create: jest.fn(async (args) => ({ id: 'eq-new', ...args.data })),
    },
    workOrder: {
      findUnique: jest.fn(async () => opts.wo ?? null),
      update: jest.fn(async (args) => { updates.push(args.data); return {}; }),
      findMany: jest.fn(async () => []),
      updateMany: jest.fn(async (args) => { updates.push(args.data); return { count: 1 }; }),
    },
  };
  const workOrders: any = {
    shotraCompleted$: new Subject<string>(),
    createFromShotra: jest.fn(async () => ({ workOrder: { id: 'wo-1', code: 'MGT-001-00007' }, created: true })),
  };
  const reports: any = { issue: jest.fn(async () => ({ token: 'tok', expiresAt: new Date() })) };
  const shotra: any = { delivered: jest.fn(async () => (opts.shotraFails ? Promise.reject(new Error('Shotra respondió 502')) : { ok: true })) };
  return { service: new ShotraBridgeService(prisma, workOrders, reports, shotra), prisma, workOrders, reports, shotra, updates };
}

describe('ShotraBridgeService.receiveContract', () => {
  it('si el ofertante no usa Magenta, no crea nada', async () => {
    const { service, workOrders } = setup({ technician: null });
    await expect(service.receiveContract(contract())).resolves.toEqual({ created: false, reason: 'NOT_MAGENTA_USER' });
    expect(workOrders.createFromShotra).not.toHaveBeenCalled();
  });

  it('crea el cliente del solicitante y la OT con el precio acordado', async () => {
    const { service, prisma, workOrders } = setup();
    const res = await service.receiveContract(contract());
    expect(prisma.client.create.mock.calls[0][0].data).toMatchObject({ technicianId: 'tech-1', shotraRequesterId: REQUESTER, name: 'Marta Gómez', phone: '3001234567' });
    const [tech, , dto, shotra] = workOrders.createFromShotra.mock.calls[0];
    expect(tech).toBe('tech-1');
    expect(dto).toMatchObject({ clientId: 'client-1', title: 'Arreglar el aire', scheduledAt: '2026-12-10T14:00:00.000Z' });
    expect(dto.description).toContain('Aires acondicionados');
    expect(shotra).toEqual({ contractId: CONTRACT, code: 'SHO-00042', agreedPrice: 150000, currency: 'COP' });
    expect(res).toEqual({ created: true, workOrderId: 'wo-1', workOrderCode: 'MGT-001-00007' });
  });

  it('reutiliza el cliente de un solicitante que ya llegó por Shotra (y lo desarchiva)', async () => {
    const existing = { id: 'client-9', technicianId: 'tech-1', address: 'x', latitude: null, longitude: null, archivedAt: new Date() };
    const { service, prisma, workOrders } = setup({ client: existing });
    await service.receiveContract(contract());
    expect(prisma.client.create).not.toHaveBeenCalled();
    expect(prisma.client.update).toHaveBeenCalledWith({ where: { id: 'client-9' }, data: { archivedAt: null } });
    expect(workOrders.createFromShotra.mock.calls[0][1]).toBe(existing);
  });
});

describe('ShotraBridgeService.notifyDelivered', () => {
  const wo = (over: any = {}) => ({
    id: 'wo-1', code: 'MGT-001-00007', technicianId: 'tech-1', source: 'SHOTRA', status: 'COMPLETED', shotraContractId: CONTRACT,
    shotraDeliveredAt: null, completedAt: new Date('2026-12-10T16:00:00Z'), technician: { authorizaUserId: PROVIDER }, ...over,
  });

  it('avisa a Shotra con el enlace del informe y marca la entrega', async () => {
    const { service, shotra, updates } = setup({ wo: wo() });
    await expect(service.notifyDelivered('wo-1')).resolves.toBe(true);
    expect(shotra.delivered).toHaveBeenCalledWith(CONTRACT, {
      providerAuthorizaUserId: PROVIDER, completedAt: '2026-12-10T16:00:00.000Z',
      reportUrl: 'https://magenta.cyclonet.com.co/informe/tok', workOrderCode: 'MGT-001-00007',
    });
    expect(updates[0]).toMatchObject({ shotraSyncError: null });
    expect(updates[0].shotraDeliveredAt).toBeInstanceOf(Date);
  });

  it('si Shotra no responde, guarda el error para reintentar', async () => {
    const { service, updates } = setup({ wo: wo(), shotraFails: true });
    await expect(service.notifyDelivered('wo-1')).resolves.toBe(false);
    expect(updates[0]).toEqual({ shotraSyncError: 'Shotra respondió 502' });
  });

  it.each([
    ['una OT propia', { source: 'DIRECT' }],
    ['una OT abierta', { status: 'IN_PROGRESS' }],
    ['una entrega ya avisada', { shotraDeliveredAt: new Date() }],
  ])('no avisa %s', async (_, over) => {
    const { service, shotra } = setup({ wo: wo(over) });
    await expect(service.notifyDelivered('wo-1')).resolves.toBe(false);
    expect(shotra.delivered).not.toHaveBeenCalled();
  });

  it('al cerrar una OT de Shotra se avisa sola', async () => {
    const { service, workOrders, shotra } = setup({ wo: wo() });
    service.onModuleInit();
    workOrders.shotraCompleted$.next('wo-1');
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(shotra.delivered).toHaveBeenCalled();
  });
});

describe('ShotraBridgeService con el equipo elegido en Shotra', () => {
  const withEquipment = (equipment: any) => contract({ request: { ...contract().request, category: 'Mantenimiento general', equipment } });

  it('crea el equipo del cliente con su tipo (y su plantilla) y lo liga a la OT preventiva', async () => {
    const { service, prisma, workOrders } = setup();
    await service.receiveContract(withEquipment({ typeKey: 'aire-acondicionado', brand: ' LG ', model: 'Dual Inverter', location: 'Comedor' }));
    expect(prisma.equipment.create.mock.calls[0][0].data).toMatchObject({
      technicianId: 'tech-1', clientId: 'client-1', typeId: 't-aire', name: 'Aire acondicionado (Comedor)', brand: 'LG', model: 'Dual Inverter', location: 'Comedor',
    });
    expect(workOrders.createFromShotra.mock.calls[0][2]).toMatchObject({ equipmentId: 'eq-new', kind: 'PREVENTIVE' });
  });

  it('reutiliza el mismo equipo del cliente (sin importar mayúsculas)', async () => {
    const mine = { id: 'eq-1', typeId: 't-aire', brand: 'LG', model: 'dual inverter', location: 'comedor' };
    const { service, prisma, workOrders } = setup({ equipment: [mine] });
    await service.receiveContract(withEquipment({ typeKey: 'aire-acondicionado', brand: 'lg', model: 'Dual Inverter', location: 'Comedor' }));
    expect(prisma.equipment.create).not.toHaveBeenCalled();
    expect(workOrders.createFromShotra.mock.calls[0][2].equipmentId).toBe('eq-1');
  });

  it('un tipo que Magenta no tiene queda como "Otro" con el nombre que llegó', async () => {
    const { service, prisma } = setup();
    await service.receiveContract(withEquipment({ typeKey: 'planta-electrica', typeName: 'Planta eléctrica' }));
    expect(prisma.equipment.create.mock.calls[0][0].data).toMatchObject({ typeId: 't-otro', name: 'Planta eléctrica' });
  });

  it('sin equipo, la OT no lleva equipo', async () => {
    const { service, prisma, workOrders } = setup();
    await service.receiveContract(contract());
    expect(prisma.equipment.create).not.toHaveBeenCalled();
    expect(workOrders.createFromShotra.mock.calls[0][2].equipmentId).toBeUndefined();
  });

  it('el catálogo para Shotra deja "Otro" al final', async () => {
    const { service } = setup({ types: [
      { key: 'otro', name: 'Otro', icon: 'tools' }, { key: 'ascensor', name: 'Ascensor', icon: 'building-up' },
    ] });
    expect((await service.equipmentTypes()).map((t: any) => t.key)).toEqual(['ascensor', 'otro']);
  });
});

describe('ShotraBridgeService.contractCancelled', () => {
  const open = { id: 'wo-1', code: 'MGT-001-00007', status: 'SCHEDULED', technician: { authorizaUserId: PROVIDER } };

  it('cancela la OT abierta con el motivo del cliente', async () => {
    const { service, updates } = setup({ wo: open });
    await expect(service.contractCancelled(CONTRACT, { providerAuthorizaUserId: PROVIDER, reason: 'Ya lo arreglé', byRequester: true }))
      .resolves.toEqual({ found: true, status: 'CANCELLED', changed: true });
    expect(updates[0]).toMatchObject({ status: 'CANCELLED', cancelReason: 'Cancelado en Shotra por el cliente: Ya lo arreglé' });
  });

  it('si canceló el técnico, el motivo lo dice', async () => {
    const { service, updates } = setup({ wo: { ...open, status: 'IN_PROGRESS' } });
    await service.contractCancelled(CONTRACT, { providerAuthorizaUserId: PROVIDER, byRequester: false });
    expect(updates[0].cancelReason).toBe('Cancelado en Shotra por usted');
  });

  it('no toca una OT terminada o ya cancelada, ni falla sin OT', async () => {
    for (const status of ['COMPLETED', 'CANCELLED']) {
      const { service, updates } = setup({ wo: { ...open, status } });
      await expect(service.contractCancelled(CONTRACT, { providerAuthorizaUserId: PROVIDER })).resolves.toMatchObject({ changed: false });
      expect(updates).toHaveLength(0);
    }
    await expect(setup().service.contractCancelled(CONTRACT, { providerAuthorizaUserId: PROVIDER })).resolves.toEqual({ found: false });
  });

  it('rechaza el aviso si el técnico no es el ofertante', async () => {
    const { service } = setup({ wo: open });
    await expect(service.contractCancelled(CONTRACT, { providerAuthorizaUserId: REQUESTER })).rejects.toThrow('no es el ofertante');
  });
});
