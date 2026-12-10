import { UnauthorizedException } from '@nestjs/common';
import { InternalKeyGuard } from './internal-key.guard';

const ctx = (headers: Record<string, unknown>) => ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as any;

describe('InternalKeyGuard', () => {
  const guard = new InternalKeyGuard();
  const original = process.env.INTERNAL_API_KEY;
  beforeAll(() => (process.env.INTERNAL_API_KEY = 'clave-de-prueba'));
  afterAll(() => (process.env.INTERNAL_API_KEY = original));

  it('deja pasar con la clave correcta', () => {
    expect(guard.canActivate(ctx({ 'x-internal-key': 'clave-de-prueba' }))).toBe(true);
  });

  it('sin clave o con otra, 401', () => {
    expect(() => guard.canActivate(ctx({}))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(ctx({ 'x-internal-key': 'otra' }))).toThrow(UnauthorizedException);
  });

  it('si el servidor no tiene clave configurada, nadie pasa', () => {
    process.env.INTERNAL_API_KEY = '';
    expect(() => guard.canActivate(ctx({ 'x-internal-key': '' }))).toThrow(UnauthorizedException);
    process.env.INTERNAL_API_KEY = 'clave-de-prueba';
  });
});
