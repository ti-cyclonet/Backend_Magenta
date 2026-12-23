import { Injectable } from '@nestjs/common';

/** InOut respondió que no, con su código (PRICE_CHANGED, NO_STOCK…). */
export class InoutRejection extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`InOut respondió ${status}${code ? `: ${code}` : ''}`);
  }
}

/** InOut no respondió. Con `sent: false` se sabe que la petición no llegó. */
export class InoutUnavailable extends Error {
  constructor(readonly sent: boolean, reason: string) {
    super(`InOut no respondió: ${reason}`);
  }
}

export type PartItemType = 'product' | 'material' | 'material_t';

export interface PartLine { itemType: PartItemType; itemId: string; quantity: number }

export interface PartQuote {
  store: { id: string; slug: string | null; name: string; nit: string; phone: string; address: string; city: string; whatsapp: string | null };
  items: { itemType: PartItemType; itemId: string; name: string; imageUrl: string | null; quantity: number; unitPrice: number; subtotal: number; available: number; madeToOrder: boolean; short: boolean }[];
  subtotal: number;
  deliveryFee: number | null;
  total: number;
  delivery: { deliveryEnabled: boolean; deliveryFee: number; zones: { name: string; fee: number }[]; otherZones: boolean; pickupEnabled: boolean; pickupAddress: string; pickupNotes: string };
  plans: { plan: string; depositRequired: number }[];
  open: boolean;
  opensAt: string | null;
  legal: { terms: string; habeasData: string };
}

export interface InoutOrder {
  ref: string;
  orderCode: string;
  trackingToken: string | null;
  status: string;
  fulfillment: string | null;
  items: { name: string; quantity: number; unitPrice: number; subtotal: number }[];
  deliveryFee: number;
  total: number;
  balanceDue: number;
  depositDeadline: string | null;
}

/** Errores de conexión en los que la petición no alcanzó a salir. */
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Backend de InOut por la red interna (INOUT_API_URL), con INTERNAL_API_KEY.
 * Solo usa las rutas `internal/magenta`: almacenes que activaron «Vender a
 * técnicos de Magenta», sin costos ni datos privados.
 */
@Injectable()
export class InoutClient {
  private get base() {
    const fallback = process.env.NODE_ENV === 'production' ? 'http://cyclonet-inout-api:3001' : 'http://localhost:3001';
    return (process.env.INOUT_API_URL || fallback).replace(/\/+$/, '');
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
    let res: Response;
    let data: any;
    try {
      res = await fetch(`${this.base}/api/internal/magenta${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      data = await res.json().catch(() => null);
    } catch (err: any) {
      const code = String(err?.cause?.code || err?.name || '');
      throw new InoutUnavailable(!NOT_SENT.has(code), code);
    }
    if (res.ok) return data as T;
    // Solo un 404/409 con código es una respuesta del negocio; lo demás es una falla (clave, versión, caída).
    if ((res.status === 404 || res.status === 409) && typeof data?.code === 'string') throw new InoutRejection(res.status, data.code);
    throw new InoutUnavailable(res.status >= 500, `HTTP ${res.status}`);
  }

  availability(city: string | null): Promise<{ inCity: number; largestCity: number }> {
    return this.request('GET', `/availability?${new URLSearchParams(city ? { city } : {})}`, undefined, 4000);
  }

  search(query: { q?: string; city?: string | null; storeId?: string }) {
    const params = Object.entries(query).filter((e): e is [string, string] => !!e[1]);
    return this.request<unknown[]>('GET', `/parts?${new URLSearchParams(params)}`);
  }

  quote(body: { storeId: string; items: PartLine[]; fulfillment?: string; deliveryZone?: string }): Promise<PartQuote> {
    return this.request('POST', '/quote', body);
  }

  order(body: Record<string, unknown>): Promise<InoutOrder> {
    return this.request('POST', '/orders', body, 15000);
  }

  status(refs: string[]): Promise<InoutOrder[]> {
    return this.request('POST', '/orders/status', { refs });
  }
}
