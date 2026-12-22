import { PayBase, PayRateType, Prisma } from '@prisma/client';

/** Tarifa con la que una empresa le paga a su técnico cada orden terminada. */
export interface PayRate {
  rateType: PayRateType | null;
  rateBase: PayBase;
  rateValue: number | null;
}

export interface PayRow extends PayRate {
  /** Valor que la empresa escribió para esta orden: manda sobre la tarifa. */
  customAmount: number | null;
  /** Valor congelado al liquidar. */
  amount: number | null;
}

/** Campos que necesita payAmount. */
export const PAY_SELECT = {
  rateType: true, rateBase: true, rateValue: true, customAmount: true, amount: true,
} satisfies Prisma.TechnicianPaySelect;

/**
 * Pago del técnico por una orden, en pesos enteros. Mientras no se liquide
 * sigue los costos (el repuesto se puede registrar después del cierre).
 * null = todavía no tiene tarifa.
 */
export function payAmount(pay: PayRow, chargedAmount: number | null, costs: { total: number }[]): number | null {
  if (pay.amount !== null) return pay.amount;
  if (pay.customAmount !== null) return pay.customAmount;
  if (pay.rateType === null || pay.rateValue === null) return null;
  if (pay.rateType === 'FIXED') return Math.round(pay.rateValue);
  const spent = pay.rateBase === 'NET_COSTS' ? costs.reduce((sum, c) => sum + c.total, 0) : 0;
  const base = Math.max(0, (chargedAmount ?? 0) - spent);
  return Math.round((base * pay.rateValue) / 100);
}

const COMPANY_RATE = { payRateType: true, payRateBase: true, payRateValue: true } as const;

/**
 * Deja la orden terminada pendiente de pago al técnico asignado, con la tarifa
 * de ese momento: cambiarla después no cambia lo que ya trabajó.
 */
export async function recordPay(tx: Prisma.TransactionClient, workOrderId: string): Promise<void> {
  const wo = await tx.workOrder.findUniqueOrThrow({
    where: { id: workOrderId },
    select: { technicianId: true, assignedTechnicianId: true, technician: { select: COMPANY_RATE } },
  });
  // El dueño no se paga a sí mismo.
  if (!wo.assignedTechnicianId || wo.assignedTechnicianId === wo.technicianId) return;
  const member = await tx.teamMember.findUnique({
    where: { companyId_technicianId: { companyId: wo.technicianId, technicianId: wo.assignedTechnicianId } },
    select: COMPANY_RATE,
  });
  const rate = member?.payRateType ? member : wo.technician;
  await tx.technicianPay.create({
    data: {
      workOrderId,
      companyId: wo.technicianId,
      technicianId: wo.assignedTechnicianId,
      rateType: rate.payRateType,
      rateBase: rate.payRateBase,
      rateValue: rate.payRateValue,
    },
  });
}
