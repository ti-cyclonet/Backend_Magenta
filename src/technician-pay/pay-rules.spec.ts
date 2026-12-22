import { PayRow, payAmount, recordPay } from './pay-rules';

const pay = (over: Partial<PayRow> = {}): PayRow => ({ rateType: 'PERCENT', rateBase: 'CHARGED', rateValue: 40, customAmount: null, amount: null, ...over });
const costs = [{ total: 50_000 }, { total: 30_000 }];

describe('payAmount', () => {
  it('porcentaje sobre lo cobrado', () => expect(payAmount(pay(), 200_000, costs)).toBe(80_000));
  it('porcentaje sobre lo cobrado menos los costos', () => expect(payAmount(pay({ rateBase: 'NET_COSTS' }), 200_000, costs)).toBe(48_000));
  it('si los costos superan lo cobrado, no queda negativo', () => expect(payAmount(pay({ rateBase: 'NET_COSTS' }), 60_000, costs)).toBe(0));
  it('valor fijo, aunque la visita no se cobre', () => expect(payAmount(pay({ rateType: 'FIXED', rateValue: 35_000 }), 0, costs)).toBe(35_000));
  it('redondea a pesos', () => expect(payAmount(pay({ rateValue: 33.33 }), 100_001, [])).toBe(33_330));
  it('el valor especial manda sobre la tarifa, también en cero', () => expect(payAmount(pay({ customAmount: 0 }), 200_000, [])).toBe(0));
  it('lo liquidado no cambia', () => expect(payAmount(pay({ amount: 70_000, customAmount: 1 }), 999, costs)).toBe(70_000));
  it('sin tarifa no hay valor', () => expect(payAmount(pay({ rateType: null, rateValue: null }), 200_000, [])).toBeNull());
});

describe('recordPay', () => {
  const general = { payRateType: 'PERCENT', payRateBase: 'CHARGED', payRateValue: 40 };
  const run = async (assigned: string | null, member: any) => {
    const create = jest.fn();
    await recordPay({
      workOrder: { findUniqueOrThrow: async () => ({ technicianId: 'e', assignedTechnicianId: assigned, technician: general }) },
      teamMember: { findUnique: async () => member }, technicianPay: { create },
    } as any, 'wo');
    return create.mock.calls[0]?.[0].data;
  };

  it('usa la tarifa propia del técnico', async () => {
    expect(await run('ana', { payRateType: 'FIXED', payRateBase: 'CHARGED', payRateValue: 30_000 })).toMatchObject({ companyId: 'e', technicianId: 'ana', rateType: 'FIXED', rateValue: 30_000 });
  });
  it('sin tarifa propia, la general', async () => expect(await run('ana', { ...general, payRateType: null })).toMatchObject({ rateType: 'PERCENT', rateValue: 40 }));
  it('una orden sin técnico asignado no genera pago', async () => expect(await run(null, null)).toBeUndefined());
});
