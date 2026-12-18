/**
 * Fechas de los mantenimientos recurrentes, en hora de Colombia (UTC-5 todo
 * el año). Funciones puras: las cubren los tests.
 */
export type PlanUnit = 'WEEKS' | 'MONTHS';
const OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Siguiente fecha: suma semanas o meses conservando la hora. Un mes sin ese
 * día usa el último (31 ene + 1 mes → 28/29 feb). Se calcula desde la fecha
 * base del plan (`anchorDay`), para que tras febrero vuelva al 31.
 */
export function addInterval(from: Date, every: number, unit: PlanUnit, anchorDay?: number): Date {
  if (unit === 'WEEKS') return new Date(from.getTime() + every * 7 * DAY_MS);
  const local = new Date(from.getTime() - OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth() + every;
  const wanted = anchorDay ?? local.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const next = Date.UTC(y, m, Math.min(wanted, last), local.getUTCHours(), local.getUTCMinutes());
  return new Date(next + OFFSET_MS);
}

/** Día del mes (hora de Colombia) de una fecha: el ancla de los planes mensuales. */
export const dayOfMonth = (d: Date) => new Date(d.getTime() - OFFSET_MS).getUTCDate();

/**
 * Fechas futuras de un plan dentro de [from, to): desde su próxima visita
 * (las anteriores ya tienen OT), con el ancla de día de los planes mensuales.
 */
export function upcomingDates(plan: { nextDueAt: Date; every: number; unit: PlanUnit }, from: Date, to: Date, max = 60): Date[] {
  const anchor = plan.unit === 'MONTHS' ? dayOfMonth(plan.nextDueAt) : undefined;
  const out: Date[] = [];
  let d = plan.nextDueAt;
  for (let i = 0; i < 1000 && d < to && out.length < max; i++) {
    if (d >= from) out.push(d);
    d = addInterval(d, plan.every, plan.unit, anchor);
  }
  return out;
}

/** Ya toca crear la OT de esa fecha (faltan `leadDays` días o menos). */
export const isDue = (dueAt: Date, leadDays: number, now: Date) => dueAt.getTime() - leadDays * DAY_MS <= now.getTime();

/** Nueva fecha con el día de `day` y la hora de `timeOf` (al ajustar la próxima visita desde el cierre). */
export function withTimeOf(day: Date, timeOf: Date): Date {
  const d = new Date(day.getTime() - OFFSET_MS);
  const t = new Date(timeOf.getTime() - OFFSET_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), t.getUTCHours(), t.getUTCMinutes()) + OFFSET_MS);
}
