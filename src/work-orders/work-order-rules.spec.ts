import { canTransition, costTotal, formatWorkOrderCode, periodBounds, profitOf, statusesBefore } from './work-order-rules';

describe('estados de la OT', () => {
  it('permite cerrar desde programada, en curso o en espera', () => {
    expect(statusesBefore('COMPLETED').sort()).toEqual(['IN_PROGRESS', 'ON_HOLD', 'SCHEDULED']);
  });

  it('los estados finales no cambian', () => {
    expect(canTransition('COMPLETED', 'CANCELLED')).toBe(false);
    expect(canTransition('CANCELLED', 'IN_PROGRESS')).toBe(false);
  });

  it('no vuelve a programada', () => {
    expect(statusesBefore('SCHEDULED')).toEqual([]);
  });
});

describe('utilidades', () => {
  it('formatea el código', () => {
    expect(formatWorkOrderCode(1, 1)).toBe('MGT-001-00001');
    expect(formatWorkOrderCode(15, 42)).toBe('MGT-015-00042');
    expect(formatWorkOrderCode(1000, 123456)).toBe('MGT-1000-123456');
  });

  it('redondea el total del costo al centavo', () => {
    expect(costTotal(3, 0.1)).toBe(0.3);
    expect(costTotal(1.5, 20000)).toBe(30000);
  });

  it('el mes va en hora de Colombia', () => {
    const { from, to } = periodBounds('2026-12');
    expect(from.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(to.toISOString()).toBe('2027-01-01T05:00:00.000Z');
  });

  it('utilidad = cobrado - costos - comisión', () => {
    expect(profitOf({ chargedAmount: 150000, costs: [{ total: 40000 }, { total: 10000 }], commissionAmount: 3000 }))
      .toEqual({ revenue: 150000, costs: 50000, commission: 3000, technicianPay: 0, profit: 97000 });
    expect(profitOf({ chargedAmount: null, costs: [], commissionAmount: null }).profit).toBe(0);
  });
});
