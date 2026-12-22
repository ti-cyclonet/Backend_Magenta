import { WorkOrderStatus } from '@prisma/client';
import { PayRow, payAmount } from '../technician-pay/pay-rules';

/**
 * Estados de la OT. COMPLETED y CANCELLED son finales. Se puede cerrar desde
 * SCHEDULED: el técnico a veces registra el trabajo después de hacerlo.
 */
const TRANSITIONS: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  SCHEDULED: ['IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'COMPLETED', 'CANCELLED'],
  ON_HOLD: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransition(from: WorkOrderStatus, to: WorkOrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Estados desde los que se llega a `to` (para la actualización condicional). */
export function statusesBefore(to: WorkOrderStatus): WorkOrderStatus[] {
  return (Object.keys(TRANSITIONS) as WorkOrderStatus[]).filter((s) => canTransition(s, to));
}

export function isClosed(status: WorkOrderStatus): boolean {
  return status === 'COMPLETED' || status === 'CANCELLED';
}

/**
 * Códigos de Magenta: MGT-<cuenta>-<consecutivo>, p. ej. MGT-001-00001. El
 * número de cuenta se rellena a 3 dígitos y el consecutivo a 5, y los dos
 * crecen sin tope (MGT-1000-100000). Cada cuenta numera lo suyo desde 1.
 */
export function formatWorkOrderCode(accountNumber: number, seq: number): string {
  return `MGT-${String(accountNumber).padStart(3, '0')}-${String(seq).padStart(5, '0')}`;
}

/** Total de una línea de costo, al centavo. */
export function costTotal(quantity: number, unitCost: number): number {
  return Math.round(quantity * unitCost * 100) / 100;
}

/** Inicio y fin (exclusivo) de un mes 'YYYY-MM' en hora de Colombia (UTC-5). */
export function periodBounds(period: string): { from: Date; to: Date } {
  const [y, m] = period.split('-').map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1, 5)), to: new Date(Date.UTC(y, m, 1, 5)) };
}

/** Inicio del día de hoy en Colombia. */
export function startOfToday(now: Date = new Date()): Date {
  const b = new Date(now.getTime() - 5 * 60 * 60 * 1000);
  return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), 5));
}

export interface ProfitInput {
  chargedAmount: number | null;
  costs: { total: number }[];
  commissionAmount: number | null;
  /** Lo que la empresa le paga al técnico que la hizo. */
  technicianPay?: PayRow | null;
}

/** Utilidad de una OT: valor cobrado menos costos y comisión de Magenta. */
export function profitOf(wo: ProfitInput) {
  const revenue = wo.chargedAmount ?? 0;
  const costs = Math.round(wo.costs.reduce((sum, c) => sum + c.total, 0) * 100) / 100;
  const commission = wo.commissionAmount ?? 0;
  const technicianPay = (wo.technicianPay && payAmount(wo.technicianPay, wo.chargedAmount, wo.costs)) ?? 0;
  return { revenue, costs, commission, technicianPay, profit: Math.round((revenue - costs - commission - technicianPay) * 100) / 100 };
}
