import { BadRequestException, ConflictException } from '@nestjs/common';
import { WorkOrdersService } from './work-orders.service';

const TECH = 'tech-1';

function setup(overrides: Partial<Record<string, any>> = {}) {
  const wo: any = {
    id: 'wo-1',
    technicianId: TECH,
    status: 'IN_PROGRESS',
    source: 'DIRECT',
    currency: 'COP',
    startedAt: new Date('2026-12-04T13:00:00Z'),
    checklist: { filtros: true },
    findings: null,
    recommendations: null,
    signedByName: null,
    chargedAmount: null,
    equipment: {
      id: 'eq-1',
      lastMaintenanceAt: null,
      type: { checklist: [{ key: 'filtros', label: 'Filtros', type: 'check', required: true }] },
    },
    costs: [],
    partOrders: [],
    commissionCharge: null,
    ...overrides,
  };
  const calls: Record<string, any[]> = { updateMany: [], chargeCreate: [], equipmentUpdate: [] };
  const tx = {
    workOrder: {
      findUniqueOrThrow: async () => ({ technicianId: wo.technicianId, assignedTechnicianId: null, technician: {} }),
      updateMany: jest.fn(async (args) => {
        calls.updateMany.push(args);
        if (!(args.where.status.in ?? [args.where.status]).includes(wo.status)) return { count: 0 };
        Object.assign(wo, args.data);
        return { count: 1 };
      }),
    },
    $executeRaw: jest.fn(async () => 0),
    commissionCharge: { aggregate: jest.fn(async () => ({ _sum: { commissionAmount: overrides.used ?? null } })), create: jest.fn(async (args) => { calls.chargeCreate.push(args); wo.commissionCharge = args.data; }) },
    equipment: { update: jest.fn(async (args) => { calls.equipmentUpdate.push(args); }) },
    maintenancePlan: {
      findUnique: jest.fn(async () => overrides.plan ?? null),
      update: jest.fn(async (args) => { calls.planUpdate = [...(calls.planUpdate ?? []), args]; }),
    },
  };
  const prisma: any = {
    workOrder: { findFirst: jest.fn(async () => ({ ...wo })), updateMany: tx.workOrder.updateMany },
    workOrderCost: { deleteMany: jest.fn(async (args) => ({ count: args.where.id === 'cost-1' ? 1 : 0 })) },
    $transaction: jest.fn(async (fn) => fn(tx)),
  };
  const schemes: any = {
    monthlyCap: jest.fn(async () => overrides.cap ?? null),
    commissionFor: jest.fn(async (amount: number) =>
      amount > 0 ? { ratePercent: 2, commissionAmount: Math.min(Math.round(amount * 0.02), 10000) } : null),
  };
  const service = new WorkOrdersService(prisma, {} as any, {} as any, schemes);
  return { service, wo, calls, schemes };
}

describe('WorkOrdersService.complete', () => {
  it('tope mensual: cobra solo lo que falta y, ya en el tope, no cobra', async () => {
    const parcial = setup({ cap: 50000, used: 48000 });
    await parcial.service.complete(TECH, 'wo-1', { chargedAmount: 300000 } as any);
    expect(parcial.calls.chargeCreate[0].data).toMatchObject({ commissionAmount: 2000, uncappedAmount: 6000 });
    expect(parcial.calls.chargeCreate[0].data.status).toBeUndefined();

    const lleno = setup({ cap: 50000, used: 50000 });
    await lleno.service.complete(TECH, 'wo-1', { chargedAmount: 300000 } as any);
    expect(lleno.calls.chargeCreate[0].data).toMatchObject({ commissionAmount: 0, uncappedAmount: 6000, status: 'WAIVED' });
  });

  it('cierra la OT, devenga la comisión y actualiza el equipo', async () => {
    const { service, wo, calls } = setup();
    const result = await service.complete(TECH, 'wo-1', { chargedAmount: 150000, equipmentStatus: 'OPERATIVE' } as any);

    expect(wo.status).toBe('COMPLETED');
    expect(calls.chargeCreate[0].data).toMatchObject({
      workOrderId: 'wo-1', grossAmount: 150000, ratePercent: 2, commissionAmount: 3000, source: 'DIRECT',
    });
    expect(calls.equipmentUpdate[0].data).toMatchObject({ status: 'OPERATIVE' });
    expect(calls.equipmentUpdate[0].data.lastMaintenanceAt).toBeInstanceOf(Date);
    expect(result.totals).toEqual({ revenue: 150000, costs: 0, commission: 3000, technicianPay: 0, profit: 147000 });
  });

  it('sin valor cobrado no hay cargo', async () => {
    const { service, calls } = setup();
    await service.complete(TECH, 'wo-1', { chargedAmount: 0 } as any);
    expect(calls.chargeCreate).toHaveLength(0);
  });

  it('cerrar dos veces no genera un segundo cargo', async () => {
    const { service, calls, schemes } = setup({ status: 'COMPLETED' });
    await service.complete(TECH, 'wo-1', { chargedAmount: 150000 } as any);
    expect(calls.updateMany).toHaveLength(0);
    expect(calls.chargeCreate).toHaveLength(0);
    expect(schemes.commissionFor).not.toHaveBeenCalled();
  });

  it('exige los ítems obligatorios del checklist', async () => {
    const { service } = setup({ checklist: {} });
    await expect(service.complete(TECH, 'wo-1', { chargedAmount: 1000 } as any)).rejects.toThrow(BadRequestException);
  });

  it('una foto obligatoria del checklist exige una evidencia ligada a ella', async () => {
    const type = {
      checklist: [
        { key: 'filtros', label: 'Filtros', type: 'check', required: true },
        { key: 'foto-final', label: 'Foto final', type: 'photo', required: true },
      ],
    };
    const equipment = { id: 'eq-1', lastMaintenanceAt: null, type };
    const sinFoto = setup({ equipment });
    await expect(sinFoto.service.complete(TECH, 'wo-1', { chargedAmount: 1000 } as any)).rejects.toThrow('Foto final');

    const conFoto = setup({ equipment, evidence: [{ checklistKey: 'foto-final' }] });
    await conFoto.service.complete(TECH, 'wo-1', { chargedAmount: 1000 } as any);
    expect(conFoto.wo.status).toBe('COMPLETED');
  });

  it('no cierra una OT cancelada', async () => {
    const { service } = setup({ status: 'CANCELLED' });
    await expect(service.complete(TECH, 'wo-1', { chargedAmount: 1000 } as any)).rejects.toThrow(ConflictException);
  });

  it('rechaza una hora de cierre en el futuro', async () => {
    const { service } = setup();
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await expect(service.complete(TECH, 'wo-1', { chargedAmount: 1000, completedAt: future } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('si otra petición la canceló en el medio, no cobra', async () => {
    const { service, wo, calls } = setup();
    const original = (service as any).prisma.$transaction;
    (service as any).prisma.$transaction = jest.fn(async (fn: any) => { wo.status = 'CANCELLED'; return original(fn); });
    await expect(service.complete(TECH, 'wo-1', { chargedAmount: 1000 } as any)).rejects.toThrow(ConflictException);
    expect(calls.chargeCreate).toHaveLength(0);
  });
});

describe('WorkOrdersService.create', () => {
  it('el código lleva el número de cuenta del técnico y su consecutivo', async () => {
    const account = { accountNumber: 15, workOrderSeq: 41 };
    const created: any[] = [];
    const tx = {
      technician: {
        update: jest.fn(async (args) => {
          expect(args.data).toEqual({ workOrderSeq: { increment: 1 } });
          account.workOrderSeq += 1;
          return { ...account };
        }),
      },
      workOrder: { create: jest.fn(async (args) => { created.push(args.data); return args.data; }) },
    };
    const prisma: any = { $transaction: jest.fn(async (fn) => fn(tx)) };
    const clients: any = { own: jest.fn(async () => ({ id: 'c-1', address: 'Cra 1', latitude: null, longitude: null })) };
    const service = new WorkOrdersService(prisma, clients, {} as any, {} as any);

    await service.create(TECH, { clientId: 'c-1', title: 'Mantenimiento' } as any);
    await service.create(TECH, { clientId: 'c-1', title: 'Revisión' } as any);

    expect(created.map((d) => d.code)).toEqual(['MGT-015-00042', 'MGT-015-00043']);
    expect(created[0].address).toBe('Cra 1');
  });
});

describe('WorkOrdersService sin conexión', () => {
  it('al iniciar vale la hora del teléfono', async () => {
    const { service, wo } = setup({ status: 'SCHEDULED', startedAt: null });
    const at = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await service.changeStatus(TECH, 'wo-1', { status: 'IN_PROGRESS', at } as any);
    expect(wo.startedAt).toEqual(new Date(at));
  });

  it('rechaza una hora de inicio en el futuro', async () => {
    const { service } = setup({ status: 'SCHEDULED', startedAt: null });
    const at = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await expect(service.changeStatus(TECH, 'wo-1', { status: 'IN_PROGRESS', at } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('repetir el borrado de un costo no falla', async () => {
    const { service } = setup();
    await expect(service.removeCost(TECH, 'wo-1', 'cost-1')).resolves.toEqual({ deleted: true });
    await expect(service.removeCost(TECH, 'wo-1', 'ya-borrado')).resolves.toEqual({ deleted: false });
  });
});

describe('WorkOrdersService con Shotra', () => {
  it('el valor de una OT de Shotra es el acordado allá y se avisa la entrega', async () => {
    const { service, calls } = setup({ source: 'SHOTRA', shotraAgreedPrice: 150000 });
    const done: string[] = [];
    service.shotraCompleted$.subscribe((id) => done.push(id));
    await service.complete(TECH, 'wo-1', { chargedAmount: 90000 } as any);
    expect(calls.updateMany[0].data.chargedAmount).toBe(150000);
    expect(calls.chargeCreate[0].data).toMatchObject({ grossAmount: 150000, commissionAmount: 3000, source: 'SHOTRA' });
    expect(done).toEqual(['wo-1']);
  });

  it('una OT propia no avisa a Shotra', async () => {
    const { service } = setup();
    const done: string[] = [];
    service.shotraCompleted$.subscribe((id) => done.push(id));
    await service.complete(TECH, 'wo-1', { chargedAmount: 90000 } as any);
    expect(done).toEqual([]);
  });
});

describe('WorkOrdersService con mantenimiento recurrente', () => {
  it('al cerrar con otra fecha de próximo mantenimiento, el plan se mueve a esa fecha con su hora', async () => {
    const plan = { id: 'plan-1', active: true, nextDueAt: new Date('2027-03-10T14:00:00Z') };
    const { service, calls } = setup({ plan });
    await service.complete(TECH, 'wo-1', { chargedAmount: 0, nextMaintenanceAt: '2027-04-02T17:00:00.000Z' } as any);
    expect(calls.planUpdate[0]).toEqual({ where: { id: 'plan-1' }, data: { nextDueAt: new Date('2027-04-02T14:00:00.000Z') } });
  });

  it('sin plan, cerrar no toca planes', async () => {
    const { service, calls } = setup();
    await service.complete(TECH, 'wo-1', { chargedAmount: 0, nextMaintenanceAt: '2027-04-02T17:00:00.000Z' } as any);
    expect(calls.planUpdate).toBeUndefined();
  });
});

describe('WorkOrdersService con Kotiza', () => {
  const AT = new Date('2027-01-15T14:00:00.000Z');
  function kotiza(over: Record<string, any> = {}) {
    const s = setup({ status: 'SCHEDULED', kotizaCitaId: 'cita-1', scheduledAt: AT, durationMinutes: 60, ...over });
    const sent: string[] = [];
    s.service.kotizaChanged$.subscribe((id) => sent.push(id));
    jest.spyOn(s.service, 'get').mockResolvedValue({} as any);
    return { ...s, sent };
  }

  it('mover la orden o cambiar su duración avisa a Kotiza', async () => {
    for (const dto of [{ scheduledAt: '2027-01-16T15:00:00.000Z' }, { durationMinutes: 90 }]) {
      const { service, wo, sent } = kotiza();
      await service.update(TECH, 'wo-1', dto as any);
      expect(wo.kotizaPending).toBe(true);
      expect(sent).toEqual(['wo-1']);
    }
  });

  it('guardar otros datos, la misma hora o quitar la fecha no avisa', async () => {
    for (const dto of [{ findings: 'Filtro sucio' }, { scheduledAt: AT.toISOString(), durationMinutes: 60 }, { scheduledAt: null }]) {
      const { service, wo, sent } = kotiza();
      await service.update(TECH, 'wo-1', dto as any);
      expect(wo.kotizaPending).toBeUndefined();
      expect(sent).toEqual([]);
    }
  });

  it('cancelar y terminar avisan; iniciar no', async () => {
    const c = kotiza();
    await c.service.changeStatus(TECH, 'wo-1', { status: 'CANCELLED', reason: 'No hay repuesto' } as any);
    expect([c.wo.kotizaPending, c.sent]).toEqual([true, ['wo-1']]);

    const i = kotiza();
    await i.service.changeStatus(TECH, 'wo-1', { status: 'IN_PROGRESS' } as any);
    expect([i.wo.kotizaPending, i.sent]).toEqual([undefined, []]);

    const t = kotiza({ status: 'IN_PROGRESS' });
    await t.service.complete(TECH, 'wo-1', { chargedAmount: 100000 } as any);
    expect([t.wo.kotizaPending, t.sent]).toEqual([true, ['wo-1']]);
  });

  it('una orden que no viene de Kotiza no avisa', async () => {
    const { service, wo, sent } = kotiza({ kotizaCitaId: null });
    await service.update(TECH, 'wo-1', { scheduledAt: '2027-01-16T15:00:00.000Z' } as any);
    expect([wo.kotizaPending, sent]).toEqual([undefined, []]);
  });
});
