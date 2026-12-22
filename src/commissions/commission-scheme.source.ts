import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizaClient } from './authoriza.client';
import { CommissionResult, CommissionRuleLike, calculateCommission, periodKey } from './commission-calc';

export interface ActiveScheme {
  id: string;
  validFrom: string;
  validTo: string | null;
  billingThreshold: number;
  /** Tope de comisión por técnico y mes; null = sin tope. */
  monthlyCap?: number | null;
  tiers: (Omit<CommissionRuleLike, 'active'> & { planKey: string })[];
}

/** Umbral de facturación si Authoriza no responde y no hay nada leído antes. */
export const DEFAULT_BILLING_THRESHOLD = 12000;
// Plan sin paquete: acceso base, toda la app (no hay paquete gratuito).
const PLAN_KEY = 'BASE';
const CACHE_MS = 10 * 60 * 1000;
const MISS_CACHE_MS = 60 * 1000;

/**
 * Esquema de comisión de Magenta por periodo. La fuente de verdad es Authoriza
 * (Configuración → Comisiones); aquí se guarda en caché y, del mes en curso,
 * se copia a commission_rules como respaldo por si Authoriza no responde.
 */
@Injectable()
export class CommissionSchemeSource {
  private readonly logger = new Logger(CommissionSchemeSource.name);
  private readonly cache = new Map<string, { at: number; scheme: ActiveScheme | null }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly authoriza: AuthorizaClient,
  ) {}

  async active(period: string): Promise<ActiveScheme | null> {
    const hit = this.cache.get(period);
    if (hit && Date.now() - hit.at < (hit.scheme ? CACHE_MS : MISS_CACHE_MS)) return hit.scheme;

    let scheme: ActiveScheme | null = null;
    try {
      scheme = await this.authoriza.getActiveCommissionScheme('MAGENTA', period);
      if (period === periodKey(new Date()) && scheme?.tiers?.length) await this.saveBackup(scheme);
    } catch (err: any) {
      this.logger.warn(`No se pudo leer el esquema de comisión de ${period} en Authoriza; se usa el respaldo local. ${err.message}`);
    }
    this.cache.set(period, { at: Date.now(), scheme });
    return scheme;
  }

  /** Comisión de una OT cerrada en ese mes (null si no hay valor cobrado o no aplica ningún tramo). */
  async commissionFor(chargedAmount: number | null | undefined, period: string): Promise<CommissionResult | null> {
    const scheme = await this.active(period);
    const rules: CommissionRuleLike[] = scheme?.tiers?.length
      ? scheme.tiers.filter((t) => t.planKey === PLAN_KEY).map((t) => ({ ...t, active: true }))
      : await this.prisma.commissionRule.findMany({ where: { planKey: PLAN_KEY, active: true } });
    return calculateCommission(rules, chargedAmount);
  }

  async billingThreshold(period: string): Promise<number> {
    const scheme = await this.active(period);
    return scheme ? scheme.billingThreshold : DEFAULT_BILLING_THRESHOLD;
  }

  /** Tope mensual por técnico; sin respuesta de Authoriza, el del respaldo local. */
  async monthlyCap(period: string): Promise<number | null> {
    const scheme = await this.active(period);
    if (scheme) return scheme.monthlyCap ?? null;
    const rule = await this.prisma.commissionRule.findFirst({ where: { planKey: PLAN_KEY, active: true }, select: { monthlyCap: true } });
    return rule?.monthlyCap ?? null;
  }

  private async saveBackup(scheme: ActiveScheme) {
    await this.prisma.$transaction([
      this.prisma.commissionRule.deleteMany({}),
      this.prisma.commissionRule.createMany({
        data: scheme.tiers.map((t) => ({
          planKey: t.planKey, minAmount: t.minAmount, maxAmount: t.maxAmount, ratePercent: t.ratePercent,
          minFee: t.minFee, maxFee: t.maxFee, priority: t.priority, active: true,
          monthlyCap: scheme.monthlyCap ?? null,
        })),
      }),
    ]);
  }
}
