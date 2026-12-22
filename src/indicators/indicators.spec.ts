import { IndicatorOrder, computeIndicators, computeTeam, lastPeriods } from './indicators';

const NOW = new Date('2026-12-18T17:00:00Z'); // 12:00 p. m. en Bogotá
let n = 0;
const order = (over: Partial<IndicatorOrder>): IndicatorOrder => ({
  id: `o${++n}`, kind: 'PREVENTIVE', createdAt: new Date('2026-12-01T14:00:00Z'), scheduledAt: null, startedAt: null,
  completedAt: new Date('2026-12-10T20:00:00Z'), chargedAmount: 100000, costs: [], commissionAmount: 2000,
  clientId: 'c1', clientName: 'Restaurante La Fogata', equipmentId: null, equipmentName: null, clientRating: null, ...over,
});

describe('computeIndicators', () => {
  it('los últimos meses van del más viejo al actual, en hora de Colombia', () => {
    expect(lastPeriods(3, NOW)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(lastPeriods(2, new Date('2027-01-01T03:00:00Z'))).toEqual(['2026-11', '2026-12']); // aún 31 dic en Bogotá
  });

  it('suma cada mes (meses sin trabajos en cero) y la utilidad descuenta costos y comisión', () => {
    const r = computeIndicators([
      order({ costs: [{ total: 30000 }] }),
      order({ completedAt: new Date('2026-11-05T15:00:00Z'), chargedAmount: 50000, commissionAmount: 1000 }),
    ], { months: 3, now: NOW });
    expect(r.months).toEqual([
      { period: '2026-10', completed: 0, revenue: 0, costs: 0, commission: 0, technicianPay: 0, profit: 0 },
      { period: '2026-11', completed: 1, revenue: 50000, costs: 0, commission: 1000, technicianPay: 0, profit: 49000 },
      { period: '2026-12', completed: 1, revenue: 100000, costs: 30000, commission: 2000, technicianPay: 0, profit: 68000 },
    ]);
    expect(r.totals).toEqual({ completed: 2, revenue: 150000, profit: 117000 });
  });

  it('a tiempo: terminada el día programado (hora de Colombia) o antes', () => {
    const r = computeIndicators([
      order({ scheduledAt: new Date('2026-12-10T14:00:00Z'), completedAt: new Date('2026-12-11T03:00:00Z') }), // 10 p. m. del 10: a tiempo
      order({ scheduledAt: new Date('2026-12-10T14:00:00Z'), completedAt: new Date('2026-12-11T15:00:00Z') }), // 11: tarde
      order({ scheduledAt: null }),
    ], { months: 1, now: NOW });
    expect(r.onTime).toEqual({ scheduled: 2, onTime: 1, rate: 50 });
  });

  it('respuesta: mediana de horas entre crear e iniciar las reparaciones', () => {
    const created = new Date('2026-12-01T14:00:00Z');
    const r = computeIndicators([
      order({ kind: 'CORRECTIVE', createdAt: created, startedAt: new Date(created.getTime() + 2 * 3600e3) }),
      order({ kind: 'CORRECTIVE', createdAt: created, startedAt: new Date(created.getTime() + 30 * 3600e3) }),
      order({ kind: 'CORRECTIVE', createdAt: created, startedAt: new Date(created.getTime() + 5 * 3600e3) }),
      order({ kind: 'PREVENTIVE', createdAt: created, startedAt: new Date(created.getTime() + 500 * 3600e3) }),
    ], { months: 1, now: NOW });
    expect(r.responseHours).toEqual({ measured: 3, median: 5 });
  });

  it('fallas repetidas: 2 o más reparaciones del mismo equipo en 90 días', () => {
    const eq = { equipmentId: 'e1', equipmentName: 'Aire del comedor' };
    const r = computeIndicators([
      order({ kind: 'CORRECTIVE', ...eq, completedAt: new Date('2026-12-01T15:00:00Z') }),
      order({ kind: 'CORRECTIVE', ...eq, completedAt: new Date('2026-11-01T15:00:00Z') }),
      order({ kind: 'CORRECTIVE', ...eq, completedAt: new Date('2026-08-01T15:00:00Z') }), // fuera de los 90 días
      order({ kind: 'PREVENTIVE', ...eq }),
      order({ kind: 'CORRECTIVE', equipmentId: 'e2', equipmentName: 'Ascensor' }),
    ], { months: 1, now: NOW });
    expect(r.repeatFailures).toEqual([
      { equipmentId: 'e1', name: 'Aire del comedor', clientName: 'Restaurante La Fogata', count: 2, lastAt: new Date('2026-12-01T15:00:00Z') },
    ]);
  });

  it('clientes ordenados por utilidad', () => {
    const r = computeIndicators([
      order({ clientId: 'c1', clientName: 'A', chargedAmount: 10000, commissionAmount: 0 }),
      order({ clientId: 'c2', clientName: 'B', chargedAmount: 90000, commissionAmount: 0 }),
      order({ clientId: 'c1', clientName: 'A', chargedAmount: 20000, commissionAmount: 0 }),
    ], { months: 1, now: NOW });
    expect(r.topClients.map((c) => [c.name, c.orders, c.profit])).toEqual([['B', 1, 90000], ['A', 2, 30000]]);
  });
});

describe('computeTeam', () => {
  const people = [
    { id: 'yo', name: 'Carlos', self: true, active: true },
    { id: 'ana', name: 'Ana', self: false, active: true },
    { id: 'luis', name: 'Luis', self: false, active: false },
    { id: 'eva', name: 'Eva', self: false, active: false },
  ];
  it('compara a cada persona; quien se retiró solo sale si terminó alguna', () => {
    const late = { scheduledAt: new Date('2026-12-09T14:00:00Z') };
    const fixed = { rateType: null, rateBase: 'CHARGED' as const, rateValue: null, customAmount: 30000, amount: null };
    const r = computeTeam([
      order({ executorId: 'ana', technicianPay: fixed, clientRating: 5, scheduledAt: new Date('2026-12-10T14:00:00Z') }),
      order({ executorId: 'ana', technicianPay: fixed, clientRating: 4, ...late }),
      order({ executorId: 'luis' }),
      order({ executorId: 'eva', completedAt: new Date('2026-08-10T14:00:00Z') }), // fuera de los meses pedidos
    ], people, { months: 1, now: NOW });
    expect(r).toEqual([
      { id: 'ana', name: 'Ana', self: false, active: true, completed: 2, revenue: 200000, pay: 60000, profit: 136000, onTimeRate: 50, rating: 4.5 },
      { id: 'luis', name: 'Luis', self: false, active: false, completed: 1, revenue: 100000, pay: 0, profit: 98000, onTimeRate: null, rating: null },
      { id: 'yo', name: 'Carlos', self: true, active: true, completed: 0, revenue: 0, pay: 0, profit: 0, onTimeRate: null, rating: null },
    ]);
  });
});
