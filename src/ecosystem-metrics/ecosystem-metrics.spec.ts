import { GUARDS_METADATA } from '@nestjs/common/constants';
import { InternalKeyGuard } from '../common/internal-key.guard';
import { EcosystemMetricsController } from './ecosystem-metrics.controller';

describe('Uso de Magenta para Authoriza', () => {
  it('exige la clave interna', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, EcosystemMetricsController)).toContain(InternalKeyGuard);
  });

  it('entrega actividad por técnico, órdenes y comisión sin facturar', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ userId: 'u1', lastAt: '2026-12-30T10:00:00Z', events7: 1, events30: 2 }]),
      workOrder: { count: jest.fn().mockResolvedValueOnce(6).mockResolvedValueOnce(4) },
      commissionCharge: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { commissionAmount: null }, _count: 0 }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
    };
    const r = await new EcosystemMetricsController(prisma as any).metrics();
    expect(r.activity[0].userId).toBe('u1');
    expect(r.metrics).toEqual({ orders30: 6, completed30: 4, commissionAccrued: 0, commissionCharges: 0, commissionUsers: 0 });
  });
});
