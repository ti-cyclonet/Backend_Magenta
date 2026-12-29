import { KotizaAppointmentDto } from './kotiza-appointment.dto';
import { KotizaBridgeService, phoneKey } from './kotiza-bridge.service';

const CITA = '33333333-3333-4333-8333-333333333333';
const cita = (over: Partial<KotizaAppointmentDto> = {}): KotizaAppointmentDto => ({
  authorizaUserId: '11111111-1111-4111-8111-111111111111', businessName: 'Clima Norte', status: 'CONFIRMED',
  scheduledAt: '2027-01-15T14:00:00.000Z', durationMinutes: 60, title: 'Mantenimiento de aire', address: 'Cra 1 # 2-3', quotedPrice: 120000,
  client: { name: 'Ana Pérez', phone: '3005559876' }, ...over,
});

function setup(o: { technician?: any; wo?: any; clients?: any[]; orders?: any[] } = {}) {
  const prisma: any = {
    technician: { findUnique: jest.fn(async () => (o.technician === undefined ? { id: 'tech-1' } : o.technician)) },
    workOrder: { findUnique: jest.fn(async () => o.wo ?? null), findMany: jest.fn(async () => o.orders ?? []), updateMany: jest.fn(async () => ({ count: 1 })) },
    client: { findMany: jest.fn(async () => o.clients ?? []), create: jest.fn(async (a) => ({ id: 'client-new', ...a.data })), update: jest.fn() },
  };
  const workOrders: any = { createFromKotiza: jest.fn(async () => ({ workOrder: { id: 'wo-1', code: 'MGT-001-00007' }, created: true })) };
  const kotiza: any = { appointmentChanged: jest.fn(async () => undefined) };
  return { service: new KotizaBridgeService(prisma, workOrders, kotiza), prisma, workOrders, kotiza };
}
const wo = (over: Record<string, unknown> = {}): any => ({ id: 'wo-1', code: 'MGT-001-00007', technicianId: 'tech-1', scheduledAt: new Date('2027-01-15T14:00:00.000Z'), ...over });

describe('KotizaBridgeService', () => {
  it('compara celulares sin importar cómo están escritos', () => {
    expect(phoneKey('+57 300 555-9876')).toBe(phoneKey('3005559876'));
  });

  it('si la cuenta no usa Magenta, no crea nada', async () => {
    const { service, workOrders } = setup({ technician: null });
    await expect(service.syncAppointment(CITA, cita())).resolves.toEqual({ linked: false, reason: 'NOT_MAGENTA_USER' });
    expect(workOrders.createFromKotiza).not.toHaveBeenCalled();
  });

  it('una cita confirmada crea el cliente y la orden con dirección, duración y precio', async () => {
    const { service, prisma, workOrders } = setup();
    await expect(service.syncAppointment(CITA, cita())).resolves.toEqual({ linked: true, workOrderCode: 'MGT-001-00007', changed: true });
    expect(prisma.client.create.mock.calls[0][0].data).toMatchObject({ technicianId: 'tech-1', name: 'Ana Pérez', address: 'Cra 1 # 2-3' });
    const [, , dto, kotiza] = workOrders.createFromKotiza.mock.calls[0];
    expect(dto).toMatchObject({ kind: 'PREVENTIVE', durationMinutes: 60, address: 'Cra 1 # 2-3', agreedAmount: 120000 });
    expect(kotiza).toEqual({ citaId: CITA, business: 'Clima Norte' });
  });

  it('reutiliza el cliente con el mismo celular y lo saca del archivo', async () => {
    const { service, prisma, workOrders } = setup({ clients: [{ id: 'c-9', phone: '+57 300 555 9876', archivedAt: new Date() }] });
    await service.syncAppointment(CITA, cita());
    expect(prisma.client.create).not.toHaveBeenCalled();
    expect(prisma.client.update).toHaveBeenCalledWith({ where: { id: 'c-9' }, data: { archivedAt: null } });
    expect(workOrders.createFromKotiza.mock.calls[0][1].id).toBe('c-9');
  });

  it('una cita sin confirmar o cancelada que no tiene orden no crea ninguna', async () => {
    for (const status of ['PENDING', 'CANCELLED'] as const) {
      const { service, workOrders } = setup();
      await expect(service.syncAppointment(CITA, cita({ status }))).resolves.toMatchObject({ workOrderCode: null });
      expect(workOrders.createFromKotiza).not.toHaveBeenCalled();
    }
  });

  it('repetir la misma cita no cambia la orden', async () => {
    const { service, prisma } = setup({ wo: wo() });
    await expect(service.syncAppointment(CITA, cita())).resolves.toMatchObject({ changed: false });
    expect(prisma.workOrder.updateMany).not.toHaveBeenCalled();
  });

  it('mover la cita mueve la orden solo si no ha empezado', async () => {
    const { service, prisma } = setup({ wo: wo() });
    await service.syncAppointment(CITA, cita({ scheduledAt: '2027-01-16T15:00:00.000Z' }));
    expect(prisma.workOrder.updateMany).toHaveBeenCalledWith({ where: { id: 'wo-1', status: 'SCHEDULED' }, data: { scheduledAt: new Date('2027-01-16T15:00:00.000Z') } });
  });

  it('si el cliente pide otra hora, la orden queda sin fecha hasta que el negocio confirme', async () => {
    const { service, prisma } = setup({ wo: wo() });
    await service.syncAppointment(CITA, cita({ status: 'PENDING' }));
    expect(prisma.workOrder.updateMany.mock.calls[0][0].data).toEqual({ scheduledAt: null });
  });

  it('cancelar la cita cancela la orden abierta, con el motivo', async () => {
    const { service, prisma } = setup({ wo: wo() });
    await service.syncAppointment(CITA, cita({ status: 'CANCELLED', cancelledByClient: true }));
    const args = prisma.workOrder.updateMany.mock.calls[0][0];
    expect(args.where.status.in).not.toContain('COMPLETED');
    expect(args.data).toMatchObject({ status: 'CANCELLED', cancelReason: 'Cita cancelada en Kotiza por el cliente' });
  });

  it('no toca la orden de otra cuenta', async () => {
    const { service } = setup({ wo: wo({ technicianId: 'otro' }) });
    await expect(service.syncAppointment(CITA, cita())).rejects.toThrow('otra cuenta');
  });

  describe('de vuelta a Kotiza', () => {
    const pending = (over = {}) => wo({ kotizaCitaId: CITA, kotizaPending: true, status: 'SCHEDULED', durationMinutes: 90, updatedAt: new Date('2027-01-10T00:00:00.000Z'), technician: { authorizaUserId: 'u-1' }, ...over });

    it('cuenta la nueva hora y quita la marca solo si la orden no cambió mientras tanto', async () => {
      const o = pending();
      const { service, prisma, kotiza } = setup({ wo: o });
      await expect(service.notify('wo-1')).resolves.toBe(true);
      expect(kotiza.appointmentChanged).toHaveBeenCalledWith(CITA, { authorizaUserId: 'u-1', status: 'SCHEDULED', scheduledAt: '2027-01-15T14:00:00.000Z', durationMinutes: 90 });
      expect(prisma.workOrder.updateMany).toHaveBeenCalledWith({ where: { id: 'wo-1', updatedAt: o.updatedAt }, data: { kotizaPending: false } });
    });

    it('en curso o en pausa va como programada; terminada y cancelada, tal cual', async () => {
      for (const [status, sent] of [['IN_PROGRESS', 'SCHEDULED'], ['ON_HOLD', 'SCHEDULED'], ['COMPLETED', 'COMPLETED'], ['CANCELLED', 'CANCELLED']]) {
        const { service, kotiza } = setup({ wo: pending({ status }) });
        await service.notify('wo-1');
        expect(kotiza.appointmentChanged.mock.calls[0][1].status).toBe(sent);
      }
    });

    it('si Kotiza no responde no lanza error y la marca queda para el reintento', async () => {
      const { service, prisma, kotiza } = setup({ wo: pending() });
      kotiza.appointmentChanged.mockRejectedValue(new Error('HTTP 503'));
      await expect(service.notify('wo-1')).resolves.toBe(false);
      expect(prisma.workOrder.updateMany).not.toHaveBeenCalled();
    });

    it('sin cambios pendientes no llama a Kotiza', async () => {
      const { service, kotiza } = setup({ wo: pending({ kotizaPending: false }) });
      await service.notify('wo-1');
      expect(kotiza.appointmentChanged).not.toHaveBeenCalled();
    });

    it('el reintento se detiene a las tres fallas seguidas', async () => {
      const { service, kotiza } = setup({ wo: pending(), orders: [1, 2, 3, 4, 5].map((n) => ({ id: `wo-${n}` })) });
      kotiza.appointmentChanged.mockRejectedValue(new Error('HTTP 503'));
      await service.retryNotifications();
      expect(kotiza.appointmentChanged).toHaveBeenCalledTimes(3);
    });

    it('si Kotiza manda confirmada una visita que aquí ya se canceló, se le avisa', async () => {
      const { service, prisma, kotiza } = setup({ wo: pending({ status: 'CANCELLED' }) });
      await expect(service.syncAppointment(CITA, cita())).resolves.toMatchObject({ changed: false });
      expect(prisma.workOrder.updateMany).toHaveBeenCalledWith({ where: { id: 'wo-1' }, data: { kotizaPending: true } });
      await new Promise((r) => setImmediate(r));
      expect(kotiza.appointmentChanged).toHaveBeenCalled();
    });

    it('horas ocupadas: sin duración cuentan una hora y no salen las que ya pasaron', async () => {
      const at = (h: number) => new Date(Date.UTC(2027, 0, 15, h));
      const { service } = setup({ orders: [
        { code: 'A', scheduledAt: at(10), durationMinutes: 60, kotizaCitaId: null },
        { code: 'B', scheduledAt: at(12), durationMinutes: null, kotizaCitaId: CITA },
      ] });
      await expect(service.busy('u-1', at(11), at(20))).resolves.toEqual([{ start: at(12), end: at(13), workOrderCode: 'B', appointmentId: CITA }]);
    });
  });
});
