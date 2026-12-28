import { KotizaAppointmentDto } from './kotiza-appointment.dto';
import { KotizaBridgeService, phoneKey } from './kotiza-bridge.service';

const CITA = '33333333-3333-4333-8333-333333333333';
const cita = (over: Partial<KotizaAppointmentDto> = {}): KotizaAppointmentDto => ({
  authorizaUserId: '11111111-1111-4111-8111-111111111111', businessName: 'Clima Norte', status: 'CONFIRMED',
  scheduledAt: '2027-01-15T14:00:00.000Z', durationMinutes: 60, title: 'Mantenimiento de aire', address: 'Cra 1 # 2-3', quotedPrice: 120000,
  client: { name: 'Ana Pérez', phone: '3005559876' }, ...over,
});

function setup(o: { technician?: any; wo?: any; clients?: any[] } = {}) {
  const prisma: any = {
    technician: { findUnique: jest.fn(async () => (o.technician === undefined ? { id: 'tech-1' } : o.technician)) },
    workOrder: { findUnique: jest.fn(async () => o.wo ?? null), updateMany: jest.fn(async () => ({ count: 1 })) },
    client: { findMany: jest.fn(async () => o.clients ?? []), create: jest.fn(async (a) => ({ id: 'client-new', ...a.data })), update: jest.fn() },
  };
  const workOrders: any = { createFromKotiza: jest.fn(async () => ({ workOrder: { id: 'wo-1', code: 'MGT-001-00007' }, created: true })) };
  return { service: new KotizaBridgeService(prisma, workOrders), prisma, workOrders };
}
const wo = (over = {}) => ({ id: 'wo-1', code: 'MGT-001-00007', technicianId: 'tech-1', scheduledAt: new Date('2027-01-15T14:00:00.000Z'), ...over });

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
});
