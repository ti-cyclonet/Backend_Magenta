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
    commissionCharge: null,
    ...overrides,
  };
  const calls: Record<string, any[]> = { updateMany: [], chargeCreate: [], equipmentUpdate: [] };
  const tx = {
    workOrder: {
      updateMany: jest.fn(async (args) => {
        calls.updateMany.push(args);
        if (!args.where.status.in.includes(wo.status)) return { count: 0 };
        Object.assign(wo, args.data);
        return { count: 1 };
      }),
    },
    commissionCharge: { create: jest.fn(async (args) => { calls.chargeCreate.push(args); wo.commissionCharge = args.data; }) },
    equipment: { update: jest.fn(async (args) => { calls.equipmentUpdate.push(args); }) },
  };
  const prisma: any = {
    workOrder: { findFirst: jest.fn(async () => ({ ...wo })) },
    $transaction: jest.fn(async (fn) => fn(tx)),
  };
  const schemes: any = {
    commissionFor: jest.fn(async (amount: number) =>
      amount > 0 ? { ratePercent: 2, commissionAmount: Math.min(Math.round(amount * 0.02), 10000) } : null),
  };
  const service = new WorkOrdersService(prisma, {} as any, {} as any, schemes);
  return { service, wo, calls, schemes };
}

describe('WorkOrdersService.complete', () => {
  it('cierra la OT, devenga la comisión y actualiza el equipo', async () => {
    const { service, wo, calls } = setup();
    const result = await service.complete(TECH, 'wo-1', { chargedAmount: 150000, equipmentStatus: 'OPERATIVE' } as any);

    expect(wo.status).toBe('COMPLETED');
    expect(calls.chargeCreate[0].data).toMatchObject({
      workOrderId: 'wo-1', grossAmount: 150000, ratePercent: 2, commissionAmount: 3000, source: 'DIRECT',
    });
    expect(calls.equipmentUpdate[0].data).toMatchObject({ status: 'OPERATIVE' });
    expect(calls.equipmentUpdate[0].data.lastMaintenanceAt).toBeInstanceOf(Date);
    expect(result.totals).toEqual({ revenue: 150000, costs: 0, commission: 3000, profit: 147000 });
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
