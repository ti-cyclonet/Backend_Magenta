-- CreateEnum
CREATE TYPE "CollectionAccountStatus" AS ENUM ('ISSUED', 'PAID', 'VOIDED');

-- AlterTable
ALTER TABLE "technicians" ADD COLUMN     "billingAddress" TEXT,
ADD COLUMN     "collectionSeq" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "documentNumber" TEXT,
ADD COLUMN     "documentType" TEXT,
ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "notVatResponsible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paymentInfo" TEXT;

-- CreateTable
CREATE TABLE "collection_accounts" (
    "id" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "activeWorkOrderId" TEXT,
    "number" INTEGER NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3),
    "issuerName" TEXT NOT NULL,
    "issuerDocumentType" TEXT NOT NULL,
    "issuerDocument" TEXT NOT NULL,
    "issuerPhone" TEXT,
    "issuerEmail" TEXT,
    "issuerAddress" TEXT,
    "issuerCity" TEXT,
    "paymentInfo" TEXT,
    "notVatResponsible" BOOLEAN NOT NULL DEFAULT false,
    "clientName" TEXT NOT NULL,
    "clientDocument" TEXT,
    "clientAddress" TEXT,
    "concept" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'COP',
    "status" "CollectionAccountStatus" NOT NULL DEFAULT 'ISSUED',
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "token" TEXT NOT NULL,
    "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "collection_accounts_activeWorkOrderId_key" ON "collection_accounts"("activeWorkOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "collection_accounts_token_key" ON "collection_accounts"("token");

-- CreateIndex
CREATE INDEX "collection_accounts_technicianId_status_idx" ON "collection_accounts"("technicianId", "status");

-- CreateIndex
CREATE INDEX "collection_accounts_workOrderId_idx" ON "collection_accounts"("workOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "collection_accounts_technicianId_number_key" ON "collection_accounts"("technicianId", "number");

-- AddForeignKey
ALTER TABLE "collection_accounts" ADD CONSTRAINT "collection_accounts_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_accounts" ADD CONSTRAINT "collection_accounts_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

