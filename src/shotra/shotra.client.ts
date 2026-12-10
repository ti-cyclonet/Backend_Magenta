import { Injectable } from '@nestjs/common';

/**
 * Backend de Shotra por la red interna (SHOTRA_API_URL, p. ej.
 * http://cyclonet-shotra-api:4100), con la clave INTERNAL_API_KEY.
 */
@Injectable()
export class ShotraClient {
  private get base() {
    return (process.env.SHOTRA_API_URL || 'http://localhost:4100').replace(/\/+$/, '');
  }

  /** Avisa que la OT de un contrato terminó: el contrato pasa a "por confirmar". */
  async delivered(contractId: string, body: { providerAuthorizaUserId: string; completedAt: string; reportUrl: string | null; workOrderCode: string }) {
    const res = await fetch(`${this.base}/api/internal/contracts/${contractId}/delivered`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Shotra respondió ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
    }
    return res.json().catch(() => ({}));
  }
}
