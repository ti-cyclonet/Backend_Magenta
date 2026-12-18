import { addInterval, dayOfMonth, isDue, withTimeOf } from './plan-schedule';

// 9:00 a. m. de Colombia = 14:00 UTC
const at = (d: string) => new Date(`${d}T14:00:00Z`);

describe('plan-schedule', () => {
  it('suma meses conservando el día y la hora de Colombia', () => {
    expect(addInterval(at('2026-12-10'), 3, 'MONTHS').toISOString()).toBe('2027-03-10T14:00:00.000Z');
  });

  it('un mes sin ese día usa el último, y luego vuelve al día del ancla', () => {
    const feb = addInterval(at('2027-01-31'), 1, 'MONTHS', 31);
    expect(feb.toISOString()).toBe('2027-02-28T14:00:00.000Z');
    expect(addInterval(feb, 1, 'MONTHS', 31).toISOString()).toBe('2027-03-31T14:00:00.000Z');
  });

  it('suma semanas', () => {
    expect(addInterval(at('2026-12-10'), 2, 'WEEKS').toISOString()).toBe('2026-12-24T14:00:00.000Z');
  });

  it('el día del mes es el de Colombia (no el de UTC)', () => {
    expect(dayOfMonth(new Date('2026-12-11T03:00:00Z'))).toBe(10); // 10 p. m. del 10 en Bogotá
  });

  it('toca crear la OT cuando faltan los días de anticipación o menos', () => {
    const due = at('2026-12-20');
    expect(isDue(due, 7, at('2026-12-12'))).toBe(false);
    expect(isDue(due, 7, at('2026-12-13'))).toBe(true);
  });

  it('mueve la fecha conservando la hora del plan', () => {
    expect(withTimeOf(new Date('2027-06-15T17:00:00Z'), at('2026-12-10')).toISOString()).toBe('2027-06-15T14:00:00.000Z');
  });
});
