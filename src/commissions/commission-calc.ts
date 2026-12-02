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

/** 'YYYY-MM' en hora de Colombia (UTC-5, sin horario de verano). */
export function periodKey(date: Date): string {
  const bogota = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  return `${bogota.getUTCFullYear()}-${String(bogota.getUTCMonth() + 1).padStart(2, '0')}`;
}
