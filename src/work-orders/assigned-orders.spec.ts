import { ForbiddenException } from '@nestjs/common';
import { doneBy, visibleTo } from '../team/order-access';
import { WorkOrdersService } from './work-orders.service';

const EMPRESA = 'empresa';
const ANA = 'ana';

/** Orden de la empresa, asignada a Ana, en curso. */
function setup(over: Record<string, any> = {}) {
  const wo: any = {
    id: 'wo', technicianId: EMPRESA, assignedTechnicianId: ANA, status: 'IN_PROGRESS', source: 'DIRECT', currency: 'COP',
    startedAt: new Date(), checklist: {}, findings: null, recommendations: null, signedByName: null, chargedAmount: null, agreedAmount: null,
    equipment: null, evidence: [], partOrders: [{ id: 'p1', buyerId: 'otro', storeId: 's' }], commissionCharge: { commissionAmount: 3000 }, collectionAccounts: [{ number: 1 }],
    client: { id: 'c', name: 'Hotel', phone: '1', address: 'Cra 1', city: null, latitude: null, longitude: null, notes: 'privado', documentId: 'NIT' },
    costs: [{ id: 'k1', total: 5000, addedById: EMPRESA }, { id: 'k2', total: 7000, addedById: ANA }],
    technician: { teamName: 'Fríos SAS', phone: '300' }, assignedTechnician: { id: ANA, displayName: 'Ana', phone: null },
    ...over,
  };
  const charges: any[] = [];
  const pays: any[] = [];
  const updateMany = jest.fn(async (args: any) => { Object.assign(wo, args.data); return { count: 1 }; });
  const prisma: any = {
    workOrder: { findFirst: jest.fn(async () => ({ ...wo })), updateMany },
    workOrderCost: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    $transaction: async (fn: any) => fn({
      workOrder: { updateMany, findUniqueOrThrow: async () => ({ ...wo, technician: { payRateType: 'PERCENT', payRateBase: 'CHARGED', payRateValue: 40 } }) },
      teamMember: { findUnique: async () => null }, technicianPay: { create: async (a: any) => pays.push(a.data) }, commissionCharge: { create: async (a: any) => charges.push(a.data) } }),
  };
  const schemes: any = { monthlyCap: async () => null, commissionFor: async (a: number) => ({ ratePercent: 2, commissionAmount: a * 0.02 }) };
  return { service: new WorkOrdersService(prisma, {} as any, {} as any, schemes), prisma, charges, pays, wo };
}

describe('órdenes asignadas por una empresa', () => {
  it('se ven las propias y las asignadas con vínculo activo', () => {
    expect(visibleTo(ANA)).toEqual({
      OR: [
        { technicianId: ANA },
        { assignedTechnicianId: ANA, technician: { teamMembers: { some: { activeTechnicianId: ANA } } } },
      ],
    });
  });

  it('al técnico no le llegan utilidad, comisión, cobro, costos ajenos ni datos privados del cliente', async () => {
    const res: any = await setup().service.get(ANA, 'wo');
    expect(res).toMatchObject({ role: 'ASSIGNEE', company: { name: 'Fríos SAS' }, totals: null, commissionCharge: null, partOrders: [], collectionAccounts: [] });
    expect(res.costs.map((c: any) => c.id)).toEqual(['k2']);
    expect(res.client).not.toHaveProperty('notes');
    expect(res.client).not.toHaveProperty('documentId');
  });

  it('sin técnico y abierta es «sin asignar»; las de Shotra, las cerradas y las de un independiente no', async () => {
    const flag = async (over: any) => ((await setup({ assignedTechnicianId: null, assignedTechnician: null, ...over }).service.get(EMPRESA, 'wo')) as any).unassigned;
    expect(await flag({})).toBe(true);
    expect(await flag({ source: 'SHOTRA' })).toBe(false);
    expect(await flag({ status: 'COMPLETED' })).toBe(false);
    expect(await flag({ technician: { teamName: null, phone: null } })).toBe(false);
    expect(((await setup().service.get(EMPRESA, 'wo')) as any).unassigned).toBe(false);
  });

  it('el filtro por técnico nunca sale de las órdenes de la empresa', () => {
    for (const who of ['none', EMPRESA, ANA]) expect(doneBy(EMPRESA, who)).toMatchObject({ technicianId: EMPRESA });
  });

  it('si la empresa termina una sin asignar queda a su nombre, y no se paga a sí misma', async () => {
    const { service, wo, pays } = setup({ assignedTechnicianId: null, assignedTechnician: null });
    await service.complete(EMPRESA, 'wo', { chargedAmount: 90000 } as any);
    expect(wo.assignedTechnicianId).toBe(EMPRESA);
    expect(pays).toEqual([]);
  });

  it('la empresa sí ve todo', async () => {
    const res: any = await setup().service.get(EMPRESA, 'wo');
    expect(res.role).toBe('OWNER');
    expect(res.costs).toHaveLength(2);
    expect(res.totals.commission).toBe(3000);
  });

  it('la comisión se cobra a la empresa, sobre el valor que ella fijó', async () => {
    const { service, charges } = setup({ agreedAmount: 200000 });
    await service.complete(ANA, 'wo', { chargedAmount: 1 } as any);
    expect(charges).toEqual([expect.objectContaining({ technicianId: EMPRESA, grossAmount: 200000 })]);
  });

  it('al terminar queda por liquidar el pago de Ana, con la tarifa de ese momento', async () => {
    const { service, pays } = setup();
    await service.complete(ANA, 'wo', { chargedAmount: 90000 } as any);
    expect(pays).toEqual([expect.objectContaining({ companyId: EMPRESA, technicianId: ANA, rateType: 'PERCENT', rateValue: 40 })]);
  });

  it('el pago al técnico se resta de la utilidad de la empresa; él ve solo su pago', async () => {
    const technicianPay = { rateType: 'PERCENT', rateBase: 'CHARGED', rateValue: 40, customAmount: null, amount: null, settlement: null };
    const over = { status: 'COMPLETED', chargedAmount: 100000, technicianPay };
    const empresa: any = await setup(over).service.get(EMPRESA, 'wo');
    expect(empresa.totals).toMatchObject({ technicianPay: 40000, profit: 100000 - 12000 - 3000 - 40000 });
    const ana: any = await setup(over).service.get(ANA, 'wo');
    expect(ana.technicianPay).toEqual({ amount: 40000, status: 'PENDING' });
    expect(ana.totals).toBeNull();
  });

  it('sin valor fijado, vale el que escribe el técnico', async () => {
    const { service, charges } = setup();
    await service.complete(ANA, 'wo', { chargedAmount: 90000 } as any);
    expect(charges[0]).toMatchObject({ technicianId: EMPRESA, grossAmount: 90000 });
  });

  it('el técnico no cancela, reprograma, cambia el valor ni asigna', async () => {
    const { service, prisma } = setup();
    await expect(service.changeStatus(ANA, 'wo', { status: 'CANCELLED', reason: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(ANA, 'wo', { scheduledAt: '2026-12-22T10:00:00Z' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(ANA, 'wo', { agreedAmount: 1 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.assign(ANA, 'wo', null)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.workOrder.updateMany).not.toHaveBeenCalled();
  });

  it('el técnico guarda su avance y solo borra sus costos', async () => {
    const { service, prisma } = setup();
    await service.update(ANA, 'wo', { findings: 'Filtro sucio', checklist: { filtros: true } });
    expect(prisma.workOrder.updateMany).toHaveBeenCalled();
    await service.removeCost(ANA, 'wo', 'k1');
    expect(prisma.workOrderCost.deleteMany).toHaveBeenCalledWith({ where: { id: 'k1', workOrderId: 'wo', addedById: ANA } });
  });
});
