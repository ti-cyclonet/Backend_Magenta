-- CreateEnum
CREATE TYPE "EquipmentStatus" AS ENUM ('OPERATIVE', 'NEEDS_ATTENTION', 'OUT_OF_SERVICE', 'RETIRED');

-- CreateEnum
CREATE TYPE "WorkOrderKind" AS ENUM ('CORRECTIVE', 'PREVENTIVE', 'INSTALLATION', 'INSPECTION');

-- CreateEnum
CREATE TYPE "WorkOrderSource" AS ENUM ('DIRECT', 'SHOTRA');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EvidenceStage" AS ENUM ('BEFORE', 'DURING', 'AFTER', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "CostKind" AS ENUM ('LABOR', 'PARTS', 'TRANSPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "CommissionChargeStatus" AS ENUM ('ACCRUED', 'INVOICED', 'PAID', 'WAIVED');

-- CreateTable
CREATE TABLE "technicians" (
    "id" TEXT NOT NULL,
    "authorizaUserId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "phone" TEXT,
    "city" TEXT,
    "shotraLinked" BOOLEAN NOT NULL DEFAULT false,
    "authorizaCommissionContractId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "technicians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "documentId" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "city" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "notes" TEXT,
    "shotraRequesterId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_types" (
    "id" TEXT NOT NULL,
    "technicianId" TEXT,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT,
    "fields" JSONB NOT NULL DEFAULT '[]',
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment" (
    "id" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "serial" TEXT,
    "location" TEXT,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "installedAt" TIMESTAMP(3),
    "lastMaintenanceAt" TIMESTAMP(3),
    "nextMaintenanceAt" TIMESTAMP(3),
    "status" "EquipmentStatus" NOT NULL DEFAULT 'OPERATIVE',
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_orders" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "equipmentId" TEXT,
    "kind" "WorkOrderKind" NOT NULL DEFAULT 'CORRECTIVE',
    "source" "WorkOrderSource" NOT NULL DEFAULT 'DIRECT',
    "shotraContractId" TEXT,
    "shotraContractCode" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "durationMinutes" INTEGER,
    "address" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "checklist" JSONB NOT NULL DEFAULT '{}',
    "findings" TEXT,
    "recommendations" TEXT,
    "signedByName" TEXT,
    "signatureUrl" TEXT,
    "chargedAmount" DOUBLE PRECISION,
    "currency" TEXT NOT NULL DEFAULT 'COP',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_evidence" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "stage" "EvidenceStage" NOT NULL DEFAULT 'AFTER',
    "url" TEXT NOT NULL,
    "caption" TEXT,
    "takenAt" TIMESTAMP(3),
    "publishToShotraPortfolio" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_order_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_costs" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "kind" "CostKind" NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "unitCost" DOUBLE PRECISION NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_order_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" TEXT NOT NULL,
    "planKey" TEXT NOT NULL,
    "minAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxAmount" DOUBLE PRECISION,
    "ratePercent" DOUBLE PRECISION NOT NULL,
    "minFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxFee" DOUBLE PRECISION,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_charges" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "source" "WorkOrderSource" NOT NULL,
    "grossAmount" DOUBLE PRECISION NOT NULL,
    "ratePercent" DOUBLE PRECISION NOT NULL,
    "commissionAmount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'COP',
    "periodKey" TEXT NOT NULL,
    "status" "CommissionChargeStatus" NOT NULL DEFAULT 'ACCRUED',
    "authorizaInvoiceId" TEXT,
    "invoicedPeriodKey" TEXT,
    "invoicedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "technicians_authorizaUserId_key" ON "technicians"("authorizaUserId");

-- CreateIndex
CREATE UNIQUE INDEX "technicians_email_key" ON "technicians"("email");

-- CreateIndex
CREATE INDEX "clients_technicianId_idx" ON "clients"("technicianId");

-- CreateIndex
CREATE UNIQUE INDEX "clients_technicianId_shotraRequesterId_key" ON "clients"("technicianId", "shotraRequesterId");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_types_technicianId_key_key" ON "equipment_types"("technicianId", "key");

-- CreateIndex
CREATE INDEX "equipment_technicianId_idx" ON "equipment"("technicianId");

-- CreateIndex
CREATE INDEX "equipment_clientId_idx" ON "equipment"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_code_key" ON "work_orders"("code");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_shotraContractId_key" ON "work_orders"("shotraContractId");

-- CreateIndex
CREATE INDEX "work_orders_technicianId_status_idx" ON "work_orders"("technicianId", "status");

-- CreateIndex
CREATE INDEX "work_orders_technicianId_scheduledAt_idx" ON "work_orders"("technicianId", "scheduledAt");

-- CreateIndex
CREATE INDEX "work_orders_equipmentId_idx" ON "work_orders"("equipmentId");

-- CreateIndex
CREATE INDEX "work_order_evidence_workOrderId_idx" ON "work_order_evidence"("workOrderId");

-- CreateIndex
CREATE INDEX "work_order_costs_workOrderId_idx" ON "work_order_costs"("workOrderId");

-- CreateIndex
CREATE INDEX "commission_rules_planKey_active_idx" ON "commission_rules"("planKey", "active");

-- CreateIndex
CREATE UNIQUE INDEX "commission_charges_workOrderId_key" ON "commission_charges"("workOrderId");

-- CreateIndex
CREATE INDEX "commission_charges_technicianId_status_idx" ON "commission_charges"("technicianId", "status");

-- CreateIndex
CREATE INDEX "commission_charges_status_periodKey_idx" ON "commission_charges"("status", "periodKey");

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_types" ADD CONSTRAINT "equipment_types_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_evidence" ADD CONSTRAINT "work_order_evidence_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_costs" ADD CONSTRAINT "work_order_costs_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_charges" ADD CONSTRAINT "commission_charges_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_charges" ADD CONSTRAINT "commission_charges_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

