import { WorkOrderStatus } from '@prisma/client';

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

export function formatWorkOrderCode(n: number | bigint): string {
  return `MGT-${String(n).padStart(5, '0')}`;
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

export interface ProfitInput {
  chargedAmount: number | null;
  costs: { total: number }[];
  commissionAmount: number | null;
}

/** Utilidad de una OT: valor cobrado menos costos y comisión de Magenta. */
export function profitOf(wo: ProfitInput) {
  const revenue = wo.chargedAmount ?? 0;
  const costs = Math.round(wo.costs.reduce((sum, c) => sum + c.total, 0) * 100) / 100;
  const commission = wo.commissionAmount ?? 0;
  return { revenue, costs, commission, profit: Math.round((revenue - costs - commission) * 100) / 100 };
}
