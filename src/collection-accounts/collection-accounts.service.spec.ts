import { BadRequestException, ConflictException, GoneException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { newReportToken } from '../work-orders/client-report.service';
import { CollectionAccountsService } from './collection-accounts.service';

const TECH = 'tech-1';
const dto = { id: 'acc-1', concept: 'Mantenimiento del aire', clientName: 'La Fogata', clientDocument: '900123456-7' };
const technician = {
  id: TECH, legalName: 'Carlos Rodríguez', documentType: 'CC', documentNumber: '1098765432', phone: '310', email: 'c@x.co', city: 'Cali',
  billingAddress: null, paymentInfo: 'Nequi 310', notVatResponsible: true, collectionSeq: 7,
  signatureUrl: 'https://img/firma-1.png', signaturePublicId: 'firma-1',
};
const order = (over: any = {}) => ({
  id: 'wo-1', technicianId: TECH, clientId: 'c-1', status: 'COMPLETED', chargedAmount: 180000, currency: 'COP',
  client: { id: 'c-1', name: 'La Fogata', documentId: null, address: 'Cra 1' }, technician, ...over,
});
const account = (over: any = {}) => ({
  id: 'acc-1', technicianId: TECH, number: 8, status: 'ISSUED', amount: 180000, token: newReportToken(),
  tokenExpiresAt: new Date(Date.now() + 1e8), workOrder: { code: 'MGT-001-00001', title: 'x', completedAt: new Date() }, ...over,
});

function setup({ wo = order(), acc = null, count = 1, max = 7, used = 0 }: any = {}) {
  const prisma: any = {
    workOrder: { findFirst: jest.fn(async () => wo) },
    client: { update: jest.fn() },
    technician: { findUniqueOrThrow: jest.fn(async () => technician), update: jest.fn(async (a) => ({ ...technician, ...a.data, collectionSeq: 8 })) },
    collectionAccount: {
      findUnique: jest.fn(async () => acc),
      findFirst: jest.fn(async () => acc),
      create: jest.fn(async (a) => a.data),
      update: jest.fn(async (a) => ({ ...acc, ...a.data })),
      updateMany: jest.fn(async () => ({ count })),
      count: jest.fn(async () => used),
      aggregate: jest.fn(async () => ({ _max: { number: max } })),
    },
  };
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  const storage: any = {
    uploadImage: jest.fn(async (_b, publicId) => ({ url: 'https://img/nueva.png', publicId, bytes: 1 })),
    remove: jest.fn(),
  };
  return { service: new CollectionAccountsService(prisma, storage), prisma, storage };
}

describe('emitir', () => {
  it('toma el valor de la orden, el siguiente número y una copia de los datos', async () => {
    const { service, prisma } = setup();
    await expect(service.issue(TECH, 'wo-1', dto)).resolves.toMatchObject({
      number: 8, amount: 180000, activeWorkOrderId: 'wo-1', issuerName: 'Carlos Rodríguez', clientDocument: '900123456-7', paymentInfo: 'Nequi 310',
      issuerSignatureUrl: 'https://img/firma-1.png',
    });
    // El cliente no tenía documento: se le guarda.
    expect(prisma.client.update).toHaveBeenCalledWith({ where: { id: 'c-1' }, data: { documentId: '900123456-7' } });
  });

  it('no cambia el documento que el cliente ya tenía', async () => {
    const { service, prisma } = setup({ wo: order({ client: { documentId: '1', address: null } }) });
    await service.issue(TECH, 'wo-1', dto);
    expect(prisma.client.update).not.toHaveBeenCalled();
  });

  it('reintentar con el mismo id no gasta otro número', async () => {
    const { service, prisma } = setup({ acc: account() });
    await expect(service.issue(TECH, 'wo-1', dto)).resolves.toMatchObject({ number: 8 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    await expect(setup({ acc: account({ technicianId: 'otro' }) }).service.issue(TECH, 'wo-1', dto)).rejects.toBeInstanceOf(ConflictException);
  });

  it('exige orden propia, terminada, con valor y los datos del técnico', async () => {
    await expect(setup({ wo: null }).service.issue(TECH, 'wo-1', dto)).rejects.toBeInstanceOf(NotFoundException);
    for (const wo of [order({ status: 'IN_PROGRESS' }), order({ chargedAmount: 0 }), order({ technician: { ...technician, documentNumber: null } })]) {
      await expect(setup({ wo }).service.issue(TECH, 'wo-1', dto)).rejects.toBeInstanceOf(ConflictException);
    }
  });

  it('una sola cuenta vigente por orden', async () => {
    const { service, prisma } = setup();
    prisma.collectionAccount.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '5' }));
    await expect(service.issue(TECH, 'wo-1', dto)).rejects.toThrow('ya tiene una cuenta de cobro');
  });
});

describe('consecutivo', () => {
  const issuer = { legalName: 'Carlos', documentType: 'CC', documentNumber: '1098', notVatResponsible: false };
  it('puede continuar el que ya lleva, pero no repetir números', async () => {
    const { service, prisma } = setup();
    await service.saveIssuer(TECH, { ...issuer, nextNumber: 50 });
    expect(prisma.technician.update.mock.calls[0][0].data.collectionSeq).toBe(49);
    await expect(service.saveIssuer(TECH, { ...issuer, nextNumber: 7 })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('firma del técnico', () => {
  const png = { buffer: Buffer.from('x'), mimetype: 'image/png', size: 1 };

  it('cada firma va en un archivo nuevo y la anterior se borra si nadie la usa', async () => {
    const { service, prisma, storage } = setup();
    await expect(service.setSignature(TECH, png)).resolves.toMatchObject({ signatureUrl: 'https://img/nueva.png' });
    await service.setSignature(TECH, png);
    expect(storage.uploadImage.mock.calls[0][1]).not.toBe(storage.uploadImage.mock.calls[1][1]);
    expect(prisma.collectionAccount.count).toHaveBeenCalledWith({ where: { technicianId: TECH, issuerSignatureUrl: 'https://img/firma-1.png' } });
    expect(storage.remove).toHaveBeenCalledWith('firma-1');
  });

  it('cambiarla o quitarla no borra la que usan cuentas ya emitidas', async () => {
    const { service, storage } = setup({ used: 2 });
    await service.setSignature(TECH, png);
    await expect(service.removeSignature(TECH)).resolves.toMatchObject({ signatureUrl: null });
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('rechaza lo que no es una imagen', async () => {
    const { service, storage } = setup();
    await expect(service.setSignature(TECH, undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setSignature(TECH, { ...png, mimetype: 'application/pdf' })).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.uploadImage).not.toHaveBeenCalled();
  });
});

describe('pagar y anular', () => {
  it('anular libera la orden', async () => {
    const { service, prisma } = setup({ acc: account() });
    await service.void(TECH, 'acc-1', 'Valor errado');
    expect(prisma.collectionAccount.updateMany.mock.calls[0][0]).toMatchObject({
      where: { status: 'ISSUED' }, data: { status: 'VOIDED', activeWorkOrderId: null },
    });
  });
  it('una pagada no se anula y una anulada no se paga', async () => {
    await expect(setup({ acc: account({ status: 'PAID' }), count: 0 }).service.void(TECH, 'acc-1', 'x')).rejects.toBeInstanceOf(ConflictException);
    await expect(setup({ acc: account({ status: 'VOIDED' }), count: 0 }).service.markPaid(TECH, 'acc-1', true)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('vista del cliente', () => {
  it('muestra el valor en letras y ningún id interno', async () => {
    const acc = account();
    const view = await setup({ acc }).service.view(acc.token);
    expect(view.amountInWords).toBe('Ciento ochenta mil pesos M/CTE');
    expect(JSON.stringify(view)).not.toContain(TECH);
    expect(view).not.toHaveProperty('id');
  });
  it('anulada o vencida: 410; token inválido: 404', async () => {
    const t = newReportToken();
    await expect(setup({ acc: account({ status: 'VOIDED' }) }).service.view(t)).rejects.toBeInstanceOf(GoneException);
    await expect(setup({ acc: account({ tokenExpiresAt: new Date(0) }) }).service.view(t)).rejects.toBeInstanceOf(GoneException);
    await expect(setup().service.view('abc')).rejects.toBeInstanceOf(NotFoundException);
  });
});
