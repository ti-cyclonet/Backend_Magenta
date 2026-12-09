import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CostPresetsService, MAX_PRESETS } from './cost-presets.service';

const TECH = 'tech-1';
const ID = '11111111-1111-4111-8111-111111111111';

function setup(opts: { existing?: any; count?: number; own?: any } = {}) {
  const prisma: any = {
    costPreset: {
      findMany: jest.fn(async () => [
        { id: 'a', kind: 'TRANSPORT', description: 'Taxi' },
        { id: 'b', kind: 'LABOR', description: 'Visita técnica' },
        { id: 'c', kind: 'PARTS', description: 'Filtro' },
      ]),
      findUnique: jest.fn(async () => opts.existing ?? null),
      findFirst: jest.fn(async () => (opts.own === undefined ? { id: ID, technicianId: TECH } : opts.own)),
      count: jest.fn(async () => opts.count ?? 0),
      create: jest.fn(async (args) => args.data),
      update: jest.fn(async (args) => ({ id: args.where.id, ...args.data })),
      deleteMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  return { service: new CostPresetsService(prisma), prisma };
}

describe('CostPresetsService', () => {
  it('lista primero mano de obra, luego repuestos, desplazamiento y otros', async () => {
    const { service } = setup();
    expect((await service.list(TECH)).map((p) => p.kind)).toEqual(['LABOR', 'PARTS', 'TRANSPORT']);
  });

  it('crea con cantidad 1 por defecto y la descripción sin espacios de más', async () => {
    const { service } = setup();
    const p = await service.create(TECH, { id: ID, kind: 'LABOR', description: '  Visita técnica ', unitCost: 50000 });
    expect(p).toMatchObject({ id: ID, technicianId: TECH, description: 'Visita técnica', quantity: 1, unitCost: 50000 });
  });

  it('un reenvío con el mismo id devuelve el mismo precio', async () => {
    const existing = { id: ID, technicianId: TECH };
    const { service, prisma } = setup({ existing });
    await expect(service.create(TECH, { id: ID, kind: 'LABOR', description: 'x', unitCost: 1 })).resolves.toBe(existing);
    expect(prisma.costPreset.create).not.toHaveBeenCalled();
  });

  it('un id de otro técnico está tomado', async () => {
    const { service } = setup({ existing: { id: ID, technicianId: 'otro' } });
    await expect(service.create(TECH, { id: ID, kind: 'LABOR', description: 'x', unitCost: 1 })).rejects.toBeInstanceOf(ConflictException);
  });

  it(`admite hasta ${MAX_PRESETS} precios`, async () => {
    const { service } = setup({ count: MAX_PRESETS });
    await expect(service.create(TECH, { kind: 'LABOR', description: 'x', unitCost: 1 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('solo edita los precios propios', async () => {
    const { service } = setup({ own: null });
    await expect(service.update(TECH, ID, { unitCost: 2 })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('borra solo los propios y repetir no falla', async () => {
    const { service, prisma } = setup();
    await expect(service.remove(TECH, ID)).resolves.toEqual({ deleted: true });
    expect(prisma.costPreset.deleteMany).toHaveBeenCalledWith({ where: { id: ID, technicianId: TECH } });
  });
});
