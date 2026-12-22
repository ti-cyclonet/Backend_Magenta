import { Injectable } from '@nestjs/common';

/**
 * Cliente HTTP hacia Authoriza (fuente de verdad de contratos, facturas y
 * esquemas de comisión del ecosistema). Usa fetch nativo de Node 20 y la
 * clave interna (x-internal-key).
 */
@Injectable()
export class AuthorizaClient {
  private readonly baseUrl = (process.env.AUTHORIZA_API_URL || 'http://localhost:3000').replace(/\/+$/, '');

  private async request<T = any>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T> {
    const res = await fetch(`${this.baseUrl}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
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

  /**
   * Contrato de uso de Magenta del técnico (paquete MAGENTA COMISIONES): se
   * crea al registrarse; si faltara, Authoriza lo crea. Las facturas de
   * comisión se ligan a él, y así aplica el ciclo de impago de Authoriza.
   */
  usageContract(userId: string, timeoutMs?: number): Promise<{ contractId: string; status: string }> {
    return this.request('POST', '/auth/internal/usage-contract', { userId, application: 'Magenta' }, timeoutMs);
  }

  /** Factura en Authoriza, ligada al contrato de uso (se paga en FactoNet). */
  createInvoice(input: {
    value: number;
    issueDate: string;
    expirationDate: string;
    userId: string;
    contractId: string;
    concept: string;
    periodStart: string;
    periodEnd: string;
    status: 'Issued';
  }): Promise<any> {
    return this.request('POST', '/invoices', input);
  }

  /** Factura por id (para conciliar el pago). */
  getInvoice(invoiceId: string): Promise<any> {
    return this.request('GET', `/invoices/${encodeURIComponent(invoiceId)}`);
  }
}
