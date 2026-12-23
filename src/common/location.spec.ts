import { ClientsService } from '../clients/clients.service';
import { NO_POINT, editedPoint, pointOf } from './location';

describe('punto en el mapa', () => {
  it('son las dos coordenadas o ninguna', () => {
    expect(pointOf({ latitude: 4.6, longitude: -74 })).toEqual({ latitude: 4.6, longitude: -74 });
    expect(pointOf({ latitude: 0, longitude: 0 })).toEqual({ latitude: 0, longitude: 0 });
    expect(pointOf({ latitude: 4.6 })).toEqual(NO_POINT);
  });

  it('al editar: gana el que se envía; otra dirección sin punto lo borra; la misma no lo toca', () => {
    expect(editedPoint({ address: 'Otra', latitude: 4, longitude: -74 }, 'Cra 1')).toEqual({ latitude: 4, longitude: -74 });
    expect(editedPoint({ latitude: null, longitude: null }, 'Cra 1')).toEqual(NO_POINT);
    expect(editedPoint({ address: 'Otra' }, 'Cra 1')).toEqual(NO_POINT);
    expect(editedPoint({ address: ' cra 1 ' }, 'Cra 1')).toBeUndefined();
    expect(editedPoint({}, 'Cra 1')).toBeUndefined();
  });

  it('el punto nuevo del cliente pasa a sus órdenes abiertas en esa dirección, no a las de otra ni a las marcadas aparte', async () => {
    const client: any = { id: 'c', technicianId: 't', address: 'Cra 1', latitude: null, longitude: null };
    const order = (id: string, address: string | null, latitude: number | null = null) => ({ id, address, latitude, longitude: latitude });
    const updateMany = jest.fn();
    const prisma: any = {
      client: { findFirst: async () => ({ ...client }), update: async (a: any) => ({ ...client, ...a.data }) },
      workOrder: { findMany: async () => [order('misma', 'cra 1'), order('sin', null), order('otra', 'Cl 9'), order('propia', 'Cra 1', 7)], updateMany },
      $transaction: async (fn: any) => fn(prisma),
    };
    await new ClientsService(prisma).update('t', 'c', { latitude: 4.6, longitude: -74 });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ['misma', 'sin'] } }, data: { latitude: 4.6, longitude: -74 } });
  });
});
