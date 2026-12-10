import { CommissionBillingService } from './commission-billing.service';

type Charge = {
  id: string; technicianId: string; commissionAmount: number; periodKey: string; status: string;
  invoicedPeriodKey: string | null; authorizaInvoiceId?: string | null;
  technician: { id: string; authorizaUserId: string; authorizaCommissionContractId: string | null };
};

const NOW = new Date('2026-12-27T12:00:00Z');

function setup(charges: Charge[], opts: { invoiceFails?: boolean; threshold?: number } = {}) {
  const match = (c: Charge, where: any) =>
    (!where.id?.in || where.id.in.includes(c.id)) &&
    (!where.status || (typeof where.status === 'string' ? c.status === where.status : where.status.in.includes(c.status))) &&
    (where.invoicedPeriodKey === undefined ||
      (where.invoicedPeriodKey === null ? c.invoicedPeriodKey === null
        : where.invoicedPeriodKey.not === null ? c.invoicedPeriodKey !== null : c.invoicedPeriodKey === where.invoicedPeriodKey)) &&
    (!where.technicianId || c.technicianId === where.technicianId);
  const prisma: any = {
    commissionCharge: {
      count: jest.fn(async ({ where }) => charges.filter((c) => match(c, where)).length),
      findMany: jest.fn(async ({ where }) => charges.filter((c) => match(c, where))),
      updateMany: jest.fn(async ({ where, data }) => {
        const hit = charges.filter((c) => match(c, where));
        hit.forEach((c) => Object.assign(c, data));
        return { count: hit.length };
      }),
    },
    technician: { update: jest.fn(async () => ({})) },
  };
  const authoriza: any = {
    usageContract: jest.fn(async () => ({ contractId: 'ctr-uso', status: 'ACTIVE' })),
    createInvoice: jest.fn(async () => {
      if (opts.invoiceFails) throw new Error('Authoriza caído');
      return { id: 77, code: 'DF-77' };
    }),
  };
  const schemes: any = { billingThreshold: jest.fn(async () => opts.threshold ?? 12000) };
  return { service: new CommissionBillingService(prisma, authoriza, schemes), authoriza, prisma };
}

const tech = { id: 't1', authorizaUserId: 'u1', authorizaCommissionContractId: null };
const charge = (id: string, amount: number, periodKey = '2026-12'): Charge => ({
  id, technicianId: 't1', commissionAmount: amount, periodKey, status: 'ACCRUED', invoicedPeriodKey: null, technician: tech,
});

describe('CommissionBillingService.runCutoff', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));

  it('por debajo del mínimo no factura: sigue acumulando', async () => {
    const charges = [charge('a', 3000), charge('b', 5000)];
    const { service, authoriza } = setup(charges);
    expect(await service.runCutoff(NOW)).toEqual({ invoiced: 0, deferred: 1 });
    expect(authoriza.createInvoice).not.toHaveBeenCalled();
    expect(charges.every((c) => c.status === 'ACCRUED' && c.invoicedPeriodKey === null)).toBe(true);
  });

  it('al superar el mínimo emite una factura ligada al contrato de uso, con meses anteriores incluidos', async () => {
    const charges = [charge('a', 9000, '2026-11'), charge('b', 6000)];
    const { service, authoriza, prisma } = setup(charges);
    expect(await service.runCutoff(NOW)).toEqual({ invoiced: 1, deferred: 0 });

    expect(authoriza.usageContract).toHaveBeenCalledWith('u1');
    expect(authoriza.createInvoice).toHaveBeenCalledWith(expect.objectContaining({
      value: 15000, userId: 'u1', contractId: 'ctr-uso', status: 'Issued',
      issueDate: '2026-12-27', expirationDate: '2027-01-08', periodStart: '2026-11-01', periodEnd: '2026-12-27',
    }));
    expect(charges.every((c) => c.status === 'INVOICED' && c.authorizaInvoiceId === '77' && c.invoicedPeriodKey === '2026-12')).toBe(true);
    expect(prisma.technician.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { authorizaCommissionContractId: 'ctr-uso' } });
  });

  it('justo en el mínimo también factura', async () => {
    const charges = [charge('a', 7000), charge('b', 5000)];
    const { service, authoriza } = setup(charges);
    expect(await service.runCutoff(NOW)).toEqual({ invoiced: 1, deferred: 0 });
    expect(authoriza.createInvoice).toHaveBeenCalledWith(expect.objectContaining({ value: 12000 }));
  });

  it('factura todo lo acumulado aunque supere el mínimo por mucho (sin tope)', async () => {
    const charges = Array.from({ length: 30 }, (_, i) => charge(`c${i}`, 10000));
    const { service, authoriza } = setup(charges);
    expect(await service.runCutoff(NOW)).toEqual({ invoiced: 1, deferred: 0 });
    expect(authoriza.createInvoice).toHaveBeenCalledWith(expect.objectContaining({ value: 300000 }));
  });

  it('una sola factura por técnico y mes: lo que se acumule después espera al mes siguiente', async () => {
    const done = { ...charge('a', 15000), status: 'INVOICED', invoicedPeriodKey: '2026-12' };
    const charges = [done, charge('b', 13000)];
    const { service, authoriza } = setup(charges);
    expect(await service.runCutoff(NOW)).toEqual({ invoiced: 0, deferred: 1 });
    expect(authoriza.createInvoice).not.toHaveBeenCalled();
  });

  it('si Authoriza falla, libera los cargos para reintentar', async () => {
    const charges = [charge('a', 20000)];
    const { service } = setup(charges, { invoiceFails: true });
    jest.spyOn(require('@nestjs/common').Logger.prototype, 'error').mockImplementation(() => undefined);
    expect(await service.runCutoff(NOW)).toEqual({ invoiced: 0, deferred: 0 });
    expect(charges[0]).toMatchObject({ status: 'ACCRUED', invoicedPeriodKey: null });
  });

  it('correrlo dos veces el mismo día no factura dos veces', async () => {
    const charges = [charge('a', 20000)];
    const { service, authoriza } = setup(charges);
    await service.runCutoff(NOW);
    await service.runCutoff(NOW);
    expect(authoriza.createInvoice).toHaveBeenCalledTimes(1);
  });
});
