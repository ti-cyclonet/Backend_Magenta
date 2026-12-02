import { Injectable } from '@nestjs/common';

/**
 * Cliente HTTP hacia Authoriza (fuente de verdad de contratos, facturas y
 * esquemas de comisión del ecosistema). Usa fetch nativo de Node 20 y la
 * clave interna (x-internal-key).
 */
@Injectable()
export class AuthorizaClient {
  private readonly baseUrl = (process.env.AUTHORIZA_API_URL || 'http://localhost:3000').replace(/\/+$/, '');

  private async request<T = any>(method: string, path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Authoriza ${method} ${path} falló (${res.status}): ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : null) as T;
  }

  /** Esquema de comisión vigente de una app en un mes ('YYYY-MM'). */
  getActiveCommissionScheme(application: string, period: string): Promise<any> {
    const q = new URLSearchParams({ application, period }).toString();
    return this.request('GET', `/commission-schemes/internal/active?${q}`);
  }
}
