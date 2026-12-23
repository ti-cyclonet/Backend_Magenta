-- CreateEnum
CREATE TYPE "PaymentAccountStatus" AS ENUM ('PENDING', 'CONNECTED', 'ERROR', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "OnlineChargeStatus" AS ENUM ('CREATED', 'PAID', 'REFUNDED', 'CANCELLED', 'EXPIRED');

-- AlterTable
ALTER TABLE "commission_charges" ADD COLUMN     "onlineChargeId" TEXT;

-- CreateTable
CREATE TABLE "payment_accounts" (
    "technicianId" TEXT NOT NULL,
    "status" "PaymentAccountStatus" NOT NULL DEFAULT 'PENDING',
    "providerUserId" TEXT,
    "accessTokenEnc" TEXT,
    "refreshTokenEnc" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3) NOT NULL,
    "connectedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_accounts_pkey" PRIMARY KEY ("technicianId")
);

-- CreateTable
CREATE TABLE "online_charges" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "activeWorkOrderId" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "fee" DOUBLE PRECISION NOT NULL,
    "status" "OnlineChargeStatus" NOT NULL DEFAULT 'CREATED',
    "preferenceId" TEXT,
    "checkoutUrl" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "mpStatus" TEXT,
    "mpPaymentId" TEXT,
    "duplicatePaymentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "online_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_accounts_status_tokenExpiresAt_idx" ON "payment_accounts"("status", "tokenExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "online_charges_activeWorkOrderId_key" ON "online_charges"("activeWorkOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "online_charges_mpPaymentId_key" ON "online_charges"("mpPaymentId");

-- CreateIndex
CREATE INDEX "online_charges_workOrderId_idx" ON "online_charges"("workOrderId");

-- CreateIndex
CREATE INDEX "online_charges_technicianId_status_idx" ON "online_charges"("technicianId", "status");

-- CreateIndex
CREATE INDEX "online_charges_status_checkedAt_idx" ON "online_charges"("status", "checkedAt");

-- AddForeignKey
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_charges" ADD CONSTRAINT "online_charges_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_charges" ADD CONSTRAINT "online_charges_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

