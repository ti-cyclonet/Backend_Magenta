import { calculateCommission, periodKey, pickRule, CommissionRuleLike } from './commission-calc';

const base: CommissionRuleLike = {
  minAmount: 0,
  maxAmount: null,
  ratePercent: 2,
  minFee: 0,
  maxFee: 10000,
  priority: 0,
  active: true,
};

describe('calculateCommission', () => {
  it('aplica la tasa sobre el valor cobrado', () => {
    expect(calculateCommission([base], 150000)).toEqual({ ratePercent: 2, commissionAmount: 3000 });
  });

  it('respeta el tope por OT', () => {
    expect(calculateCommission([base], 2000000)?.commissionAmount).toBe(10000);
  });

  it('respeta el piso', () => {
    expect(calculateCommission([{ ...base, minFee: 1000 }], 20000)?.commissionAmount).toBe(1000);
  });

  it('no cobra sin valor cobrado', () => {
    expect(calculateCommission([base], 0)).toBeNull();
    expect(calculateCommission([base], null)).toBeNull();
  });

  it('no cobra si ninguna regla activa aplica', () => {
    expect(calculateCommission([{ ...base, active: false }], 100000)).toBeNull();
  });

  it('redondea al peso', () => {
    expect(calculateCommission([base], 12345)?.commissionAmount).toBe(247);
  });
});

describe('pickRule', () => {
  it('elige la regla del rango y, si hay empate, la de mayor prioridad', () => {
    const low = { ...base, maxAmount: 100000, ratePercent: 3 };
    const high = { ...base, minAmount: 100001, ratePercent: 2 };
    const promo = { ...base, ratePercent: 1, priority: 10, maxAmount: 50000 };
    expect(pickRule([low, high], 500000)).toBe(high);
    expect(pickRule([low, high, promo], 40000)).toBe(promo);
  });
});

describe('periodKey', () => {
  it('usa la hora de Colombia', () => {
    // 1 de enero 03:00 UTC = 31 de diciembre 22:00 en Bogotá
    expect(periodKey(new Date('2027-01-01T03:00:00Z'))).toBe('2026-12');
    expect(periodKey(new Date('2027-01-01T06:00:00Z'))).toBe('2027-01');
  });
});
