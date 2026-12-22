/**
 * Cálculo de la comisión de Magenta por OT terminada.
 * Función pura: el servicio la usa al cerrar la OT y los tests la cubren.
 */

export interface CommissionRuleLike {
  minAmount: number;
  maxAmount: number | null;
  ratePercent: number;
  minFee: number;
  maxFee: number | null;
  priority: number;
  active: boolean;
}

export interface CommissionResult {
  ratePercent: number;
  commissionAmount: number;
}

/** Elige la regla activa cuyo rango contiene el monto (mayor prioridad gana). */
export function pickRule<T extends CommissionRuleLike>(rules: T[], amount: number): T | null {
  const matching = rules.filter(
    (r) => r.active && amount >= r.minAmount && (r.maxAmount == null || amount <= r.maxAmount),
  );
  if (matching.length === 0) return null;
  return matching.sort((a, b) => b.priority - a.priority)[0];
}

/**
 * Comisión = monto × tasa, con piso (minFee) y tope (maxFee), redondeada al
 * peso. Sin monto cobrado (o en cero) no hay comisión.
 */
export function calculateCommission(
  rules: CommissionRuleLike[],
  chargedAmount: number | null | undefined,
): CommissionResult | null {
  if (!chargedAmount || chargedAmount <= 0) return null;
  const rule = pickRule(rules, chargedAmount);
  if (!rule) return null;

  let fee = (chargedAmount * rule.ratePercent) / 100;
  fee = Math.max(fee, rule.minFee);
  if (rule.maxFee != null) fee = Math.min(fee, rule.maxFee);
  return { ratePercent: rule.ratePercent, commissionAmount: Math.round(fee) };
}

/**
 * Tope mensual por técnico: `used` es lo que ya suman en el mes las órdenes que
 * terminó esa persona. Devuelve lo que se cobra y, si el tope lo bajó, cuánto
 * habría sido sin él.
 */
export function applyMonthlyCap(fee: number, used: number, cap: number | null): { amount: number; uncappedAmount: number | null } {
  if (cap == null) return { amount: fee, uncappedAmount: null };
  const amount = Math.min(fee, Math.max(0, Math.round(cap - used)));
  return { amount, uncappedAmount: amount < fee ? fee : null };
}

export interface CapUsage {
  technicianId: string;
  name: string;
  self: boolean;
  commission: number;
  /** Lo que el tope le ahorró en el mes. */
  saved: number;
}

/** Cuánto lleva cada persona hacia el tope del mes (la cuenta va siempre, aunque esté en cero). */
export function capUsage(
  charges: { commissionAmount: number; uncappedAmount: number | null; status: string; assigned: { id: string; displayName: string } | null }[],
  owner: { id: string; displayName: string },
): CapUsage[] {
  const by = new Map<string, CapUsage>([[owner.id, { technicianId: owner.id, name: owner.displayName, self: true, commission: 0, saved: 0 }]]);
  for (const c of charges) {
    const who = c.assigned ?? owner;
    const row = by.get(who.id) ?? { technicianId: who.id, name: who.displayName, self: false, commission: 0, saved: 0 };
    if (c.status !== 'WAIVED') row.commission += c.commissionAmount;
    if (c.uncappedAmount != null) row.saved += c.uncappedAmount - c.commissionAmount;
    by.set(who.id, row);
  }
  return [...by.values()].sort((a, b) => b.commission - a.commission || a.name.localeCompare(b.name));
}

/** 'YYYY-MM' en hora de Colombia (UTC-5, sin horario de verano). */
export function periodKey(date: Date): string {
  const bogota = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  return `${bogota.getUTCFullYear()}-${String(bogota.getUTCMonth() + 1).padStart(2, '0')}`;
}
