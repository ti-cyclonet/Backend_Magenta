import { ConflictException, NotFoundException } from '@nestjs/common';
import { ShotraPortfolioService } from './shotra-portfolio.service';
import { ShotraError } from './shotra.client';

const URL = 'https://res.cloudinary.com/demo/image/upload/magenta/evidencias/x.jpg';

function setup(opts: { status?: string; ev?: any; shotraError?: ShotraError } = {}) {
  const prisma: any = {
    workOrder: {
      findFirst: jest.fn(async () => ({
        id: 'wo-1', title: 'Mantenimiento correctivo de computador portátil', status: opts.status ?? 'COMPLETED',
        technician: { authorizaUserId: 'u1' },
        equipment: { brand: 'HP', model: 'ThinkPad', type: { name: 'Computador' } },
      })),
    },
    workOrderEvidence: {
      findFirst: jest.fn(async () => (opts.ev === undefined ? { id: 'ev-1', stage: 'AFTER', url: URL, shotraPortfolioAt: null } : opts.ev)),
      update: jest.fn(async (args) => ({ id: 'ev-1', ...args.data })),
    },
  };
  const shotra: any = { addToPortfolio: jest.fn(async () => { if (opts.shotraError) throw opts.shotraError; return { id: 'p1', created: true }; }) };
  return { service: new ShotraPortfolioService(prisma, shotra), prisma, shotra };
}

describe('ShotraPortfolioService', () => {
  it('lleva la foto con el título de la OT y el equipo, sin datos del cliente', async () => {
    const { service, shotra, prisma } = setup();
    const res = await service.add('tech-1', 'wo-1', 'ev-1');
    expect(shotra.addToPortfolio).toHaveBeenCalledWith({
      providerAuthorizaUserId: 'u1', imageUrl: URL,
      title: 'Mantenimiento correctivo de computador portátil', description: 'Después · Computador · HP ThinkPad',
    });
    expect(prisma.workOrderEvidence.update.mock.calls[0][0].data.shotraPortfolioAt).toBeInstanceOf(Date);
    expect(res.shotraPortfolioAt).toBeInstanceOf(Date);
  });

  it('una foto ya llevada no se vuelve a enviar', async () => {
    const at = new Date();
    const { service, shotra } = setup({ ev: { id: 'ev-1', stage: 'AFTER', url: URL, shotraPortfolioAt: at } });
    await expect(service.add('tech-1', 'wo-1', 'ev-1')).resolves.toEqual({ shotraPortfolioAt: at });
    expect(shotra.addToPortfolio).not.toHaveBeenCalled();
  });

  it('solo con la orden terminada', async () => {
    const { service } = setup({ status: 'IN_PROGRESS' });
    await expect(service.add('tech-1', 'wo-1', 'ev-1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('foto de otra orden: 404', async () => {
    const { service } = setup({ ev: null });
    await expect(service.add('tech-1', 'wo-1', 'ev-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each([
    ['NO_SHOTRA_PROFILE', 404, 'active Shotra'],
    ['PORTFOLIO_FULL', 409, '10 fotos'],
  ])('explica %s', async (code, status, text) => {
    const { service, prisma } = setup({ shotraError: new ShotraError(status as number, code as string) });
    await expect(service.add('tech-1', 'wo-1', 'ev-1')).rejects.toThrow(text as string);
    expect(prisma.workOrderEvidence.update).not.toHaveBeenCalled();
  });
});
