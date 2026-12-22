-- CreateEnum
CREATE TYPE "PayRateType" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "PayBase" AS ENUM ('CHARGED', 'NET_COSTS');

-- CreateEnum
CREATE TYPE "TechnicianSettlementStatus" AS ENUM ('PENDING', 'PAID', 'VOIDED');

-- AlterTable
ALTER TABLE "team_members" ADD COLUMN     "payRateBase" "PayBase" NOT NULL DEFAULT 'CHARGED',
ADD COLUMN     "payRateType" "PayRateType",
ADD COLUMN     "payRateValue" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "technicians" ADD COLUMN     "payRateBase" "PayBase" NOT NULL DEFAULT 'CHARGED',
ADD COLUMN     "payRateType" "PayRateType",
ADD COLUMN     "payRateValue" DOUBLE PRECISION,
ADD COLUMN     "settlementSeq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "technician_pays" (
    "workOrderId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "rateType" "PayRateType",
    "rateBase" "PayBase" NOT NULL DEFAULT 'CHARGED',
    "rateValue" DOUBLE PRECISION,
    "customAmount" DOUBLE PRECISION,
    "amount" DOUBLE PRECISION,
    "settlementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "technician_pays_pkey" PRIMARY KEY ("workOrderId")
);

-- CreateTable
CREATE TABLE "technician_settlements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "ordersTotal" DOUBLE PRECISION NOT NULL,
    "adjustment" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "adjustmentNote" TEXT,
    "total" DOUBLE PRECISION NOT NULL,
    "status" "TechnicianSettlementStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "paymentReference" TEXT,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "technician_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "technician_pays_companyId_technicianId_settlementId_idx" ON "technician_pays"("companyId", "technicianId", "settlementId");

-- CreateIndex
CREATE INDEX "technician_pays_technicianId_settlementId_idx" ON "technician_pays"("technicianId", "settlementId");

-- CreateIndex
CREATE INDEX "technician_pays_settlementId_idx" ON "technician_pays"("settlementId");

-- CreateIndex
CREATE INDEX "technician_settlements_companyId_technicianId_status_idx" ON "technician_settlements"("companyId", "technicianId", "status");

-- CreateIndex
CREATE INDEX "technician_settlements_technicianId_status_idx" ON "technician_settlements"("technicianId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "technician_settlements_companyId_number_key" ON "technician_settlements"("companyId", "number");

-- AddForeignKey
ALTER TABLE "technician_pays" ADD CONSTRAINT "technician_pays_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_pays" ADD CONSTRAINT "technician_pays_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_pays" ADD CONSTRAINT "technician_pays_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_pays" ADD CONSTRAINT "technician_pays_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "technician_settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_settlements" ADD CONSTRAINT "technician_settlements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_settlements" ADD CONSTRAINT "technician_settlements_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Órdenes de empresas ya terminadas por un técnico asignado: quedan por
-- liquidar, sin tarifa hasta que la empresa la defina.
INSERT INTO "technician_pays" ("workOrderId", "companyId", "technicianId", "updatedAt")
SELECT "id", "technicianId", "assignedTechnicianId", CURRENT_TIMESTAMP
FROM "work_orders"
WHERE "status" = 'COMPLETED' AND "assignedTechnicianId" IS NOT NULL;
