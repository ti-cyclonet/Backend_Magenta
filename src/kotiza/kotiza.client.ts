import { Injectable } from '@nestjs/common';

/** En producción, sin variable, usa la red interna del servidor. */
const API_URL = () => (process.env.KOTIZA_API_URL
  || (process.env.NODE_ENV === 'production' ? 'http://cyclonet-kotiza-api:4400' : 'http://localhost:4400')).replace(/\/+$/, '');

export interface AppointmentChange {
  authorizaUserId: string;
  status: 'SCHEDULED' | 'CANCELLED' | 'COMPLETED';
  scheduledAt: string | null;
  durationMinutes: number | null;
}

@Injectable()
export class KotizaClient {
  /** Cómo quedó en Magenta la orden de esa cita. Repetirlo no cambia nada. */
  async appointmentChanged(citaId: string, body: AppointmentChange): Promise<void> {
    const res = await fetch(`${API_URL()}/api/internal/magenta/citas/${encodeURIComponent(citaId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }
}
