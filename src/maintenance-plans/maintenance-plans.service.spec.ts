import { MaintenancePlansService } from './maintenance-plans.service';

const at = (d: string) => new Date(`${d}T14:00:00Z`);

function setup(opts: { plan?: any; equipment?: any } = {}) {
  const plan = { id: 'plan-1', technicianId: 'tech-1', equipmentId: 'eq-1', every: 3, unit: 'MONTHS', nextDueAt: at('2026-12-20'), durationMinutes: 60, leadDays: 7, title: null, active: true, ...opts.plan };
  const eq = { id: 'eq-1', name: 'Aire del comedor', archivedAt: null, client: { id: 'c-1', address: 'Cra 45', latitude: null, longitude: null, archivedAt: null }, ...opts.equipment };
  const made: any[] = [];
  const members = { count: 1 };
  const prisma: any = {
    $transaction: async (fn: any) => fn(prisma),
    technician: { findUniqueOrThrow: jest.fn(async () => ({ authorizaUserId: 'user-1' })) },
    teamMember: { updateMany: jest.fn(async () => members) },
    equipment: { findUnique: jest.fn(async () => eq), update: jest.fn(async () => ({})) },
    maintenancePlan: {
      update: jest.fn(async (args) => Object.assign(plan, args.data)),
      upsert: jest.fn(async (args) => Object.assign(plan, args.update)),
      findUnique: jest.fn(async () => plan),
      findMany: jest.fn(async () => [plan]),
    },
  };
  const equipment: any = { own: jest.fn(async () => eq) };
  const workOrders: any = {
    createFromPlan: jest.fn(async (_t: string, _e: any, p: any) => {
      if (made.some((m) => m.dueAt.getTime() === p.dueAt.getTime())) return false;
      made.push(p);
      return true;
    }),
  };
  const authoriza: any = { usageContract: jest.fn(async () => ({ contractId: 'k', status: 'ACTIVE' })) };
  return { service: new MaintenancePlansService(prisma, equipment, workOrders, authoriza), authoriza, plan, made, prisma, members };
}

describe('MaintenancePlansService.generate', () => {
  it('antes de la anticipación no crea nada', async () => {
    const { service, made } = setup();
    expect(await service.generate((setup().plan), at('2026-12-01'))).toBe(0);
    expect(made).toHaveLength(0);
  });

  it('a 7 días crea la OT preventiva de esa fecha y avanza el plan y el equipo', async () => {
    const { service, plan, made, prisma } = setup();
    expect(await service.generate(plan, at('2026-12-14'))).toBe(1);
    expect(made[0]).toMatchObject({ dueAt: at('2026-12-20'), title: 'Mantenimiento preventivo: Aire del comedor', durationMinutes: 60 });
    expect(plan.nextDueAt.toISOString()).toBe(at('2027-03-20').toISOString());
    expect(prisma.equipment.update).toHaveBeenCalledWith({ where: { id: 'eq-1' }, data: { nextMaintenanceAt: at('2027-03-20') } });
  });

  it('correrlo dos veces no duplica la OT', async () => {
    const { service, plan, made } = setup();
    await service.generate(plan, at('2026-12-14'));
    await service.generate({ ...plan, nextDueAt: at('2026-12-20') }, at('2026-12-14'));
    expect(made).toHaveLength(1);
  });

  it('si estuvo apagado varios ciclos, crea solo la última fecha vencida', async () => {
    const { service, plan, made } = setup({ plan: { every: 1, unit: 'WEEKS', nextDueAt: at('2026-11-01') } });
    await service.generate(plan, at('2026-11-25'));
    expect(made.map((m) => m.dueAt.toISOString().slice(0, 10))).toEqual(['2026-11-22', '2026-11-29']);
    expect(plan.nextDueAt.toISOString().slice(0, 10)).toBe('2026-12-06');
  });

  it('un equipo archivado desactiva el plan', async () => {
    const { service, plan, made } = setup({ equipment: { archivedAt: new Date() } });
    expect(await service.generate(plan, at('2026-12-14'))).toBe(0);
    expect(plan.active).toBe(false);
    expect(made).toHaveLength(0);
  });

  it('al guardar un plan que ya toca, crea la OT enseguida', async () => {
    const { service, made } = setup();
    jest.useFakeTimers().setSystemTime(at('2026-12-15'));
    try {
      await service.save('tech-1', 'eq-1', { every: 3, unit: 'MONTHS', nextDueAt: at('2026-12-18').toISOString() });
    } finally {
      jest.useRealTimers();
    }
    expect(made).toHaveLength(1);
  });

  it('la OT nace con el técnico fijo del plan', async () => {
    const { service, plan, made } = setup({ plan: { assignedTechnicianId: 'ana' } });
    await service.generate(plan, at('2026-12-14'));
    expect(made[0]).toMatchObject({ assignedTechnicianId: 'ana' });
  });

  it('no guarda como técnico fijo a alguien que no está en el equipo', async () => {
    const { service, prisma, members } = setup();
    members.count = 0;
    const dto = { every: 3, unit: 'MONTHS' as const, nextDueAt: '2099-01-01T14:00:00Z' };
    await expect(service.save('tech-1', 'eq-1', { ...dto, assignedTechnicianId: 'ajeno' })).rejects.toThrow('ya no está en su equipo');
    expect(prisma.maintenancePlan.upsert).not.toHaveBeenCalled();
    // Sin el campo (una app sin actualizar) el técnico fijo no cambia; null lo quita.
    await service.save('tech-1', 'eq-1', dto);
    expect(prisma.maintenancePlan.upsert.mock.calls[0][0].update.assignedTechnicianId).toBeUndefined();
    await service.save('tech-1', 'eq-1', { ...dto, assignedTechnicianId: null });
    expect(prisma.maintenancePlan.upsert.mock.calls[1][0].update.assignedTechnicianId).toBeNull();
  });

  it('con la cuenta suspendida no crea nada ni avanza; al ponerse al día sigue solo', async () => {
    const { service, plan, made, authoriza } = setup();
    authoriza.usageContract.mockResolvedValue({ contractId: 'k', status: 'SUSPENDED' });
    expect(await service.generate(plan, at('2026-12-14'))).toBe(0);
    expect(made).toHaveLength(0);
    expect(plan.nextDueAt).toEqual(at('2026-12-20'));
    authoriza.usageContract.mockResolvedValue({ contractId: 'k', status: 'ACTIVE' });
    expect(await service.generate(plan, at('2026-12-19'))).toBe(1);
  });

  it('si Authoriza no responde, el mantenimiento se crea igual', async () => {
    const { service, plan, made, authoriza } = setup();
    authoriza.usageContract.mockRejectedValue(new Error('fetch failed'));
    await service.generate(plan, at('2026-12-14'));
    expect(made).toHaveLength(1);
  });

  it('pregunta una vez por cuenta, y solo si hay algo que crear', async () => {
    const { service, plan, prisma, authoriza } = setup();
    await service.generate(plan, at('2026-12-01'));
    expect(authoriza.usageContract).not.toHaveBeenCalled();
    prisma.maintenancePlan.findMany.mockResolvedValue([{ ...plan }, { ...plan, id: 'plan-2', nextDueAt: at('2026-12-18') }]);
    await service.generateAll(at('2026-12-14'));
    expect(authoriza.usageContract).toHaveBeenCalledTimes(1);
  });
});
