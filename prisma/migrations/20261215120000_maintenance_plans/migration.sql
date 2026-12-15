-- Mantenimientos recurrentes
CREATE TYPE "PlanUnit" AS ENUM ('WEEKS', 'MONTHS');

CREATE TABLE "maintenance_plans" (
    "id" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "every" INTEGER NOT NULL,
    "unit" "PlanUnit" NOT NULL,
    "nextDueAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER,
    "leadDays" INTEGER NOT NULL DEFAULT 7,
    "title" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_plans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "maintenance_plans_equipmentId_key" ON "maintenance_plans"("equipmentId");
CREATE INDEX "maintenance_plans_technicianId_idx" ON "maintenance_plans"("technicianId");
CREATE INDEX "maintenance_plans_active_nextDueAt_idx" ON "maintenance_plans"("active", "nextDueAt");

ALTER TABLE "maintenance_plans" ADD CONSTRAINT "maintenance_plans_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "maintenance_plans" ADD CONSTRAINT "maintenance_plans_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "work_orders" ADD COLUMN "maintenancePlanId" TEXT;
ALTER TABLE "work_orders" ADD COLUMN "planDueAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "work_orders_maintenancePlanId_planDueAt_key" ON "work_orders"("maintenancePlanId", "planDueAt");
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_maintenancePlanId_fkey" FOREIGN KEY ("maintenancePlanId") REFERENCES "maintenance_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
