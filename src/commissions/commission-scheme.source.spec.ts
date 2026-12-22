import { CommissionSchemeSource, DEFAULT_BILLING_THRESHOLD } from './commission-scheme.source';
import { periodKey } from './commission-calc';

const scheme = {
  id: 's1', validFrom: '2026-12', validTo: null, billingThreshold: 20000, monthlyCap: 50000,
  tiers: [{ planKey: 'BASE', minAmount: 0, maxAmount: null, ratePercent: 3, minFee: 0, maxFee: 12000, priority: 0 }],
};

function crear(authoriza: { getActiveCommissionScheme: jest.Mock }) {
  const prisma: any = {
    commissionRule: {
      findFirst: jest.fn(async () => ({ monthlyCap: 40000 })),
      findMany: jest.fn(async () => [
        { planKey: 'BASE', minAmount: 0, maxAmount: null, ratePercent: 2, minFee: 0, maxFee: 10000, priority: 0, active: true },
      ]),
      deleteMany: jest.fn(() => 'delete'),
      createMany: jest.fn(() => 'create'),
    },
    $transaction: jest.fn(async () => undefined),
  };
  return { source: new CommissionSchemeSource(prisma, authoriza as any), prisma };
}

describe('CommissionSchemeSource', () => {
  it('usa el esquema de Authoriza y guarda el del mes en curso como respaldo', async () => {
    const authoriza = { getActiveCommissionScheme: jest.fn(async () => scheme) };
    const { source, prisma } = crear(authoriza);
    const now = periodKey(new Date());

    expect(await source.commissionFor(150000, now)).toEqual({ ratePercent: 3, commissionAmount: 4500 });
    expect(await source.billingThreshold(now)).toBe(20000);
    expect(await source.monthlyCap(now)).toBe(50000);
    expect(prisma.commissionRule.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ monthlyCap: 50000 })] });
    expect(authoriza.getActiveCommissionScheme).toHaveBeenCalledTimes(1); // caché
    expect(authoriza.getActiveCommissionScheme).toHaveBeenCalledWith('MAGENTA', now);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('no toca el respaldo con esquemas de otros meses', async () => {
    const authoriza = { getActiveCommissionScheme: jest.fn(async () => scheme) };
    const { source, prisma } = crear(authoriza);
    await source.commissionFor(150000, '2020-01');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('si Authoriza no responde, calcula con la copia local y el umbral por defecto', async () => {
    const authoriza = { getActiveCommissionScheme: jest.fn(async () => { throw new Error('ECONNREFUSED'); }) };
    const { source } = crear(authoriza);
    const now = periodKey(new Date());
    expect(await source.commissionFor(150000, now)).toEqual({ ratePercent: 2, commissionAmount: 3000 });
    expect(await source.billingThreshold(now)).toBe(DEFAULT_BILLING_THRESHOLD);
    expect(await source.monthlyCap(now)).toBe(40000);
  });
});
