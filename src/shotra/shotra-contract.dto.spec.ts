import { ValidationPipe } from '@nestjs/common';
import { ShotraContractDto } from './shotra-contract.dto';

// La misma validación del backend (main.ts): un campo de más o mal formado se rechaza.
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } });
const validate = (body: unknown) => pipe.transform(body, { type: 'body', metatype: ShotraContractDto });

/** Tal como lo arma Backend_Shotra (src/magenta/magenta-bridge.service.ts). */
const fromShotra = {
  contractId: '33333333-3333-4333-8333-333333333333',
  code: 'SHO-00042',
  agreedPrice: 150000,
  currency: 'COP',
  provider: { authorizaUserId: '11111111-1111-4111-8111-111111111111', name: 'Carlos Rodríguez', email: 'carlos@correo.co' },
  requester: { authorizaUserId: '22222222-2222-4222-8222-222222222222', name: 'Marta Gómez', phone: '3001234567', email: 'marta@correo.co' },
  request: {
    title: 'Arreglar el aire', description: 'No enfría', category: 'Aires acondicionados',
    scheduledAt: '2026-12-10T14:00:00.000Z', address: 'Cra 45 # 26-85', latitude: 4.6, longitude: -74.1,
  },
};

describe('ShotraContractDto', () => {
  it('acepta el contrato tal como lo envía Shotra', async () => {
    await expect(validate(fromShotra)).resolves.toBeInstanceOf(ShotraContractDto);
  });

  it('acepta un contrato sin fecha, dirección ni teléfono', async () => {
    const { scheduledAt, address, latitude, longitude, ...request } = fromShotra.request;
    const { phone, ...requester } = fromShotra.requester;
    await expect(validate({ ...fromShotra, request, requester })).resolves.toBeDefined();
  });

  it('acepta el equipo elegido en Shotra', async () => {
    const request = { ...fromShotra.request, equipment: { typeKey: 'aire-acondicionado', typeName: 'Aire acondicionado', brand: 'LG', model: 'Dual Inverter', location: 'Comedor' } };
    await expect(validate({ ...fromShotra, request })).resolves.toBeDefined();
  });

  it('rechaza un id que no es UUID o un precio negativo', async () => {
    await expect(validate({ ...fromShotra, contractId: 'abc' })).rejects.toBeDefined();
    await expect(validate({ ...fromShotra, agreedPrice: -1 })).rejects.toBeDefined();
  });
});
