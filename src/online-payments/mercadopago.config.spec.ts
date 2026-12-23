import { createHmac } from 'crypto';
import {
  chargeReference, decryptToken, encryptToken, isAvailable, missingConfig, mpDate, readMercadoPagoConfig, signState, verifyState, verifyWebhookSignature,
} from './mercadopago.config';

const KEY = 'k'.repeat(40);
const FULL = {
  MERCADOPAGO_ENABLED: 'true', MERCADOPAGO_CLIENT_ID: '1', MERCADOPAGO_CLIENT_SECRET: 's', MERCADOPAGO_WEBHOOK_SECRET: 'w',
  PAYMENT_TOKENS_KEY: KEY, MAGENTA_PUBLIC_API_URL: 'https://api.test/api/magenta/',
} as NodeJS.ProcessEnv;

describe('Mercado Pago', () => {
  it('está apagado sin variables y con cualquiera que falte', () => {
    expect(isAvailable(readMercadoPagoConfig({} as NodeJS.ProcessEnv))).toBe(false);
    expect(isAvailable(readMercadoPagoConfig(FULL))).toBe(true);
    for (const k of Object.keys(FULL)) expect(missingConfig(readMercadoPagoConfig({ ...FULL, [k]: '' }))).toEqual([k]);
    expect(missingConfig(readMercadoPagoConfig({ ...FULL, PAYMENT_TOKENS_KEY: 'corta' }))).toEqual(['PAYMENT_TOKENS_KEY']);
    expect(readMercadoPagoConfig(FULL).redirectUri).toBe('https://api.test/api/magenta/online-payments/callback');
  });

  it('cifra los tokens y detecta si los alteran', () => {
    const sealed = encryptToken('APP_USR-1', KEY);
    expect(sealed).not.toContain('APP_USR');
    expect(decryptToken(sealed, KEY)).toBe('APP_USR-1');
    expect(() => decryptToken(sealed, 'x'.repeat(40))).toThrow();
  });

  it('el state vale 15 minutos y no se puede cambiar', () => {
    const s = signState('tec-1', KEY, 1000);
    expect(verifyState(s, KEY, 1000)).toBe('tec-1');
    expect(verifyState(s, KEY, 1000 + 16 * 60_000)).toBeNull();
    const forged = Buffer.from(JSON.stringify({ t: 'tec-2', e: 9e15 })).toString('base64url') + '.' + s.split('.')[1];
    expect(verifyState(forged, KEY, 1000)).toBeNull();
    expect(verifyState('', KEY)).toBeNull();
  });

  it('solo acepta avisos firmados', () => {
    const v1 = createHmac('sha256', 'w').update('id:123;request-id:r1;ts:1704908010;').digest('hex');
    const ok = { signature: `ts=1704908010,v1=${v1}`, requestId: 'r1', dataId: '123' };
    expect(verifyWebhookSignature(ok, 'w')).toBe(true);
    expect(verifyWebhookSignature({ ...ok, dataId: '124' }, 'w')).toBe(false);
    expect(verifyWebhookSignature({ ...ok, signature: undefined }, 'w')).toBe(false);
    expect(verifyWebhookSignature(ok, '')).toBe(false);
  });

  it('referencia y fecha en el formato de Mercado Pago', () => {
    expect(chargeReference('3f0c1c9e-8a77-4f0e-9f5e-0a1b2c3d4e5f')).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(mpDate(new Date('2026-12-24T02:00:00Z'))).toBe('2026-12-23T21:00:00.000-05:00');
  });
});
