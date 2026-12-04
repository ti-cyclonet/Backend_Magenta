import { bogotaPeriod, cutoffDate, inBillingWindow, invoiceDates } from './billing-calendar';

describe('calendario de facturación (hora de Colombia)', () => {
  it('el corte es 5 días antes del día 1 del mes siguiente', () => {
    expect(cutoffDate(new Date('2026-12-10T15:00:00Z'))).toBe('2026-12-27');
    expect(cutoffDate(new Date('2027-02-10T15:00:00Z'))).toBe('2027-02-24');
  });

  it('la ventana va del corte a fin de mes, en hora de Colombia', () => {
    expect(inBillingWindow(new Date('2026-12-26T23:00:00Z'))).toBe(false);
    // 27 a las 00:30 en Colombia = 05:30 UTC
    expect(inBillingWindow(new Date('2026-12-27T05:30:00Z'))).toBe(true);
    expect(inBillingWindow(new Date('2026-12-31T23:00:00Z'))).toBe(true);
    // 1 de enero 04:00 UTC sigue siendo 31 de diciembre en Colombia
    expect(bogotaPeriod(new Date('2027-01-01T04:00:00Z'))).toBe('2026-12');
  });

  it('la factura vence el día de pago + 7', () => {
    expect(invoiceDates(new Date('2026-12-27T12:00:00Z'))).toEqual({ issueDate: '2026-12-27', expirationDate: '2027-01-08' });
  });
});
