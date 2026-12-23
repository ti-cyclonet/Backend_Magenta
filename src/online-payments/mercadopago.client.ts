import { Injectable } from '@nestjs/common';
import { MercadoPagoConfig } from './mercadopago.config';

export interface MpTokens {
  access_token: string;
  refresh_token?: string;
  user_id?: number | string;
  expires_in?: number;
}

export interface MpPayment {
  id: number | string;
  status: string;
  transaction_amount: number | string;
  currency_id?: string;
  external_reference?: string | null;
  date_approved?: string | null;
}

export class MercadoPagoError extends Error {
  constructor(message: string, readonly status: number) {
    super(`Mercado Pago: ${message}`);
  }
}

/** Llamadas HTTP a la API de Mercado Pago. */
@Injectable()
export class MercadoPagoClient {
  private async call<T>(url: string, method: string, token: string | null, body?: unknown): Promise<T> {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new MercadoPagoError(data?.message || data?.error || `HTTP ${res.status}`, res.status);
    return data as T;
  }

  /** Cambia el code (o el refresh_token) por los tokens del técnico. */
  oauthToken(c: MercadoPagoConfig, grant: { code: string } | { refreshToken: string }): Promise<MpTokens> {
    return this.call(`${c.apiUrl}/oauth/token`, 'POST', null, {
      client_id: c.clientId,
      client_secret: c.clientSecret,
      ...('code' in grant
        ? { grant_type: 'authorization_code', code: grant.code, redirect_uri: c.redirectUri }
        : { grant_type: 'refresh_token', refresh_token: grant.refreshToken }),
    });
  }

  createPreference(c: MercadoPagoConfig, token: string, preference: Record<string, unknown>): Promise<{ id: string; init_point: string }> {
    return this.call(`${c.apiUrl}/checkout/preferences`, 'POST', token, preference);
  }

  updatePreference(c: MercadoPagoConfig, token: string, id: string, changes: Record<string, unknown>): Promise<unknown> {
    return this.call(`${c.apiUrl}/checkout/preferences/${encodeURIComponent(id)}`, 'PUT', token, changes);
  }

  getPayment(c: MercadoPagoConfig, token: string, id: string): Promise<MpPayment> {
    return this.call(`${c.apiUrl}/v1/payments/${encodeURIComponent(id)}`, 'GET', token);
  }

  /** Pagos con esa referencia, del más antiguo al más nuevo. */
  async paymentsOf(c: MercadoPagoConfig, token: string, reference: string): Promise<MpPayment[]> {
    const q = new URLSearchParams({ external_reference: reference, sort: 'date_created', criteria: 'asc' });
    const data = await this.call<any>(`${c.apiUrl}/v1/payments/search?${q}`, 'GET', token);
    // La documentación muestra la respuesta como objeto y también dentro de un arreglo.
    return (Array.isArray(data) ? data[0] : data)?.results ?? [];
  }
}
