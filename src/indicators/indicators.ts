/**
 * Indicadores del técnico (funciones puras, en hora de Colombia). Los cubren
 * los tests; el servicio solo trae los datos.
 */
import { PayRow } from '../technician-pay/pay-rules';
import { profitOf } from '../work-orders/work-order-rules';

const OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const REPEAT_WINDOW_DAYS = 90;

export interface IndicatorOrder {
  id: string;
  kind: string;
  createdAt: Date;
  scheduledAt: Date | null;
  startedAt: Date | null;
  completedAt: Date;
  chargedAmount: number | null;
  costs: { total: number }[];
  commissionAmount: number | null;
  technicianPay?: PayRow | null;
  clientId: string;
  clientName: string;
  equipmentId: string | null;
  equipmentName: string | null;
  clientRating: number | null;
  /** Quién la hizo: el técnico asignado o, si no hay, el dueño. */
  executorId?: string;
}

/** Una persona del equipo, para comparar. */
export interface TeamPerson {
  id: string;
  name: string;
  /** Es la dueña de la cuenta. */
  self: boolean;
  /** Sigue en el equipo. */
  active: boolean;
}

const bogotaDay = (d: Date) => new Date(d.getTime() - OFFSET_MS).toISOString().slice(0, 10);
const periodOf = (d: Date) => bogotaDay(d).slice(0, 7);
const round = (v: number) => Math.round(v * 100) / 100;

/** Los últimos `count` meses ('YYYY-MM'), del más viejo al actual. */
export function lastPeriods(count: number, now = new Date()): string[] {
  const local = new Date(now.getTime() - OFFSET_MS);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - (count - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

/** Inicio (UTC) del primer mes de la ventana. */
export function windowStart(count: number, now = new Date()): Date {
  const [y, m] = lastPeriods(count, now)[0].split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1) + OFFSET_MS);
}

/**
 * Empresa: lo mismo por cada persona, en los meses de la ventana. De más a
 * menos órdenes terminadas; quien ya no está solo sale si terminó alguna.
 */
export function computeTeam(orders: IndicatorOrder[], people: TeamPerson[], opts: { months: number; now?: Date }) {
  const from = windowStart(opts.months, opts.now).getTime();
  const rows = new Map(people.map((p) => [p.id, {
    ...p, completed: 0, revenue: 0, pay: 0, profit: 0, scheduled: 0, onTime: 0, ratingSum: 0, ratings: 0,
  }]));
  for (const o of orders) {
    const r = o.executorId ? rows.get(o.executorId) : undefined;
    if (!r || o.completedAt.getTime() < from) continue;
    const money = profitOf({ chargedAmount: o.chargedAmount, costs: o.costs, commissionAmount: o.commissionAmount, technicianPay: o.technicianPay });
    r.completed++;
    r.revenue += money.revenue;
    r.pay += money.technicianPay;
    r.profit += money.profit;
    if (o.scheduledAt) {
      r.scheduled++;
      if (bogotaDay(o.completedAt) <= bogotaDay(o.scheduledAt)) r.onTime++;
    }
    if (o.clientRating !== null) {
      r.ratings++;
      r.ratingSum += o.clientRating;
    }
  }
  return [...rows.values()]
    .filter((r) => r.active || r.completed)
    .sort((a, b) => b.completed - a.completed || a.name.localeCompare(b.name, 'es'))
    .map(({ scheduled, onTime, ratingSum, ratings, ...r }) => ({
      ...r,
      revenue: round(r.revenue),
      pay: round(r.pay),
      profit: round(r.profit),
      onTimeRate: scheduled ? Math.round((onTime / scheduled) * 100) : null,
      rating: ratings ? Math.round((ratingSum / ratings) * 10) / 10 : null,
    }));
}

export function computeIndicators(orders: IndicatorOrder[], opts: { months: number; now?: Date }) {
  const now = opts.now ?? new Date();
  const periods = lastPeriods(opts.months, now);
  const byPeriod = new Map(periods.map((p) => [p, { period: p, completed: 0, revenue: 0, costs: 0, commission: 0, technicianPay: 0, profit: 0 }]));

  // A tiempo: terminadas el día programado o antes.
  let scheduled = 0;
  let onTime = 0;
  // Respuesta: de crear a iniciar (o terminar) las reparaciones.
  const responseHours: number[] = [];
  const clients = new Map<string, { clientId: string; name: string; orders: number; revenue: number; profit: number }>();
  const repeats = new Map<string, { equipmentId: string; name: string; clientName: string; count: number; lastAt: Date }>();
  const repeatSince = now.getTime() - REPEAT_WINDOW_DAYS * DAY_MS;

  for (const o of orders) {
    const money = profitOf({ chargedAmount: o.chargedAmount, costs: o.costs, commissionAmount: o.commissionAmount, technicianPay: o.technicianPay });
    const m = byPeriod.get(periodOf(o.completedAt));
    if (m) {
      m.completed++;
      m.revenue += money.revenue;
      m.costs += money.costs;
      m.commission += money.commission;
      m.technicianPay += money.technicianPay;
      m.profit += money.profit;
    }
    if (o.scheduledAt) {
      scheduled++;
      if (bogotaDay(o.completedAt) <= bogotaDay(o.scheduledAt)) onTime++;
    }
    if (o.kind === 'CORRECTIVE') {
      const end = o.startedAt ?? o.completedAt;
      const hours = (end.getTime() - o.createdAt.getTime()) / 3_600_000;
      if (hours >= 0) responseHours.push(hours);
      if (o.equipmentId && o.completedAt.getTime() >= repeatSince) {
        const r = repeats.get(o.equipmentId) ?? { equipmentId: o.equipmentId, name: o.equipmentName ?? 'Equipo', clientName: o.clientName, count: 0, lastAt: o.completedAt };
        r.count++;
        if (o.completedAt > r.lastAt) r.lastAt = o.completedAt;
        repeats.set(o.equipmentId, r);
      }
    }
    const c = clients.get(o.clientId) ?? { clientId: o.clientId, name: o.clientName, orders: 0, revenue: 0, profit: 0 };
    c.orders++;
    c.revenue += money.revenue;
    c.profit += money.profit;
    clients.set(o.clientId, c);
  }

  const months = [...byPeriod.values()].map((m) => ({
    ...m, revenue: round(m.revenue), costs: round(m.costs), commission: round(m.commission), technicianPay: round(m.technicianPay), profit: round(m.profit),
  }));
  const sorted = [...responseHours].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
  const totals = months.reduce((a, m) => ({ completed: a.completed + m.completed, revenue: a.revenue + m.revenue, profit: a.profit + m.profit }), { completed: 0, revenue: 0, profit: 0 });

  return {
    months,
    totals: { completed: totals.completed, revenue: round(totals.revenue), profit: round(totals.profit) },
    onTime: { scheduled, onTime, rate: scheduled ? Math.round((onTime / scheduled) * 100) : null },
    responseHours: { measured: sorted.length, median: median === null ? null : Math.round(median * 10) / 10 },
    repeatFailures: [...repeats.values()]
      .filter((r) => r.count >= 2)
      .sort((a, b) => b.count - a.count || b.lastAt.getTime() - a.lastAt.getTime())
      .slice(0, 5),
    topClients: [...clients.values()]
      .map((c) => ({ ...c, revenue: round(c.revenue), profit: round(c.profit) }))
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 5),
  };
}
