-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN     "kotizaCitaId" TEXT,
ADD COLUMN     "kotizaBusiness" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_kotizaCitaId_key" ON "work_orders"("kotizaCitaId");
