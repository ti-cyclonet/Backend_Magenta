import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Cobro en línea con Mercado Pago (Split 1:1): cada técnico conecta SU cuenta y
 * el dinero le llega directo; la comisión de Magenta va en marketplace_fee.
 * Apagado hasta que CycloNet tenga su cuenta: ver missingConfig. Funciones puras.
 */
export interface MercadoPagoConfig {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  /** Vuelta de OAuth a este backend; debe estar registrada en la aplicación de Mercado Pago. */
  redirectUri: string;
  webhookSecret: string;
  publicApiUrl: string;
  appUrl: string;
  tokensKey: string;
  apiUrl: string;
  authUrl: string;
}

export function readMercadoPagoConfig(env: NodeJS.ProcessEnv = process.env): MercadoPagoConfig {
  const url = (v?: string) => (v || '').trim().replace(/\/+$/, '');
  const publicApiUrl = url(env.MAGENTA_PUBLIC_API_URL);
  return {
    enabled: String(env.MERCADOPAGO_ENABLED || '').trim().toLowerCase() === 'true',
    clientId: (env.MERCADOPAGO_CLIENT_ID || '').trim(),
    clientSecret: (env.MERCADOPAGO_CLIENT_SECRET || '').trim(),
    redirectUri: publicApiUrl ? `${publicApiUrl}/online-payments/callback` : '',
    webhookSecret: (env.MERCADOPAGO_WEBHOOK_SECRET || '').trim(),
    publicApiUrl,
    appUrl: url(env.MAGENTA_APP_URL) || 'https://magenta.cyclonet.com.co',
    tokensKey: (env.PAYMENT_TOKENS_KEY || '').trim(),
    apiUrl: url(env.MERCADOPAGO_API_URL) || 'https://api.mercadopago.com',
    authUrl: url(env.MERCADOPAGO_AUTH_URL) || 'https://auth.mercadopago.com/authorization',
  };
}

/** Lo que falta para encender el cobro en línea (vacío = disponible). */
export function missingConfig(c: MercadoPagoConfig): string[] {
  const missing: string[] = [];
  if (!c.enabled) missing.push('MERCADOPAGO_ENABLED');
  if (!c.clientId) missing.push('MERCADOPAGO_CLIENT_ID');
  if (!c.clientSecret) missing.push('MERCADOPAGO_CLIENT_SECRET');
  if (!c.webhookSecret) missing.push('MERCADOPAGO_WEBHOOK_SECRET');
  if (!c.publicApiUrl) missing.push('MAGENTA_PUBLIC_API_URL');
  if (c.tokensKey.length < 32) missing.push('PAYMENT_TOKENS_KEY');
  return missing;
}

export const isAvailable = (c: MercadoPagoConfig) => missingConfig(c).length === 0;

// ── Tokens de cada técnico: cifrados en la base de datos ──

const keyOf = (secret: string) => createHash('sha256').update(secret).digest();

export function encryptToken(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function decryptToken(sealed: string, secret: string): string {
  const [v, iv, tag, data] = String(sealed || '').split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Token cifrado no válido');
  const decipher = createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(iv, 'base64'), { authTagLength: 16 });
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

// ── state de OAuth: firmado, con el técnico y 15 minutos de vida ──

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const sign = (body: string, secret: string) => createHmac('sha256', secret).update(body).digest('base64url');

export function signState(technicianId: string, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ t: technicianId, e: now + 15 * 60_000, n: randomBytes(8).toString('hex') })).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

/** El técnico del state, o null si fue alterado o venció. */
export function verifyState(state: string, secret: string, now = Date.now()): string | null {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig || !sameText(sig, sign(body, secret))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return typeof data?.t === 'string' && Number(data?.e) > now ? data.t : null;
  } catch {
    return null;
  }
}

/** Cabecera x-signature ("ts=…,v1=…"): HMAC-SHA256 de "id:<data.id>;request-id:<x-request-id>;ts:<ts>;". */
export function verifyWebhookSignature(input: { signature?: string; requestId?: string; dataId?: string }, secret: string): boolean {
  const parts = new Map(String(input.signature || '').split(',').map((p) => p.trim().split('=', 2) as [string, string]));
  const ts = parts.get('ts');
  const v1 = parts.get('v1');
  if (!ts || !v1 || !secret) return false;
  const manifest =
    (input.dataId ? `id:${input.dataId.toLowerCase()};` : '') + (input.requestId ? `request-id:${input.requestId};` : '') + `ts:${ts};`;
  return sameText(v1, createHmac('sha256', secret).update(manifest).digest('hex'));
}

/** external_reference en Mercado Pago (máx. 64: letras, números, "-" y "_"). */
export const chargeReference = (chargeId: string) => `magenta-${chargeId}`;

/** Fecha como la pide Mercado Pago, en hora de Colombia. */
export const mpDate = (d: Date) => new Date(d.getTime() - 5 * 3_600_000).toISOString().replace('Z', '-05:00');
